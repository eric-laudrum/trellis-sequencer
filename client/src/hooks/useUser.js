import { useCallback, useEffect, useReducer, useState } from "react";

const USER_KEY = 'trellis_user';
const TOKEN_KEY = 'trellis_token';
const GUEST_NAME_KEY = 'trellis_guest_name';

// Window event other components can listen to when the signed-in user changes
export const USER_CHANGED_EVENT = 'userChanged';

const readStoredUser = () => {
    try {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

const readToken = () => localStorage.getItem(TOKEN_KEY);

export const getGuestName = () => {
    const stored = localStorage.getItem(GUEST_NAME_KEY);
    if (stored) return stored;
    const generated = `Guest-${Math.floor(Math.random() * 10000)}`;
    localStorage.setItem(GUEST_NAME_KEY, generated);
    return generated;
};

export const getDisplayNameForUser = (user) => {
    if (!user) return getGuestName();

    const custom = localStorage.getItem(`trellis_custom_name_${user.email}`);
    const guestName = localStorage.getItem(GUEST_NAME_KEY);
    const looksLikeGuest = (name) => /^Guest-\d+$/.test(name);

    // Never show a guest name for a signed-in user, even if an old build stored one
    if (custom && custom !== guestName && !looksLikeGuest(custom)) return custom;

    return user.email ? user.email.split('@')[0] : 'User';
};

export const useUser = () => {
    const [user, setUser] = useState(readStoredUser);
    const [token, setToken] = useState(readToken);
    const [, refreshName] = useReducer((count) => count + 1, 0);

    const syncFromStorage = useCallback(() => {
        setUser(readStoredUser());
        setToken(readToken());
        refreshName();
    }, []);

    useEffect(() => {
        // Keep the room header in sync when a login/logout happens elsewhere
        const sync = () => syncFromStorage();
        window.addEventListener(USER_CHANGED_EVENT, sync);
        window.addEventListener('storage', sync);
        window.addEventListener('focus', sync);
        return () => {
            window.removeEventListener(USER_CHANGED_EVENT, sync);
            window.removeEventListener('storage', sync);
            window.removeEventListener('focus', sync);
        };
    }, [syncFromStorage]);

    const signIn = useCallback((userData) => {
        if (userData) localStorage.setItem(USER_KEY, JSON.stringify(userData));
        syncFromStorage();
        window.dispatchEvent(new Event(USER_CHANGED_EVENT));
        window.dispatchEvent(new Event('userNameUpdated'));
    }, [syncFromStorage]);

    const signOut = useCallback(() => {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        syncFromStorage();
        window.dispatchEvent(new Event(USER_CHANGED_EVENT));
        window.dispatchEvent(new Event('userNameUpdated'));
    }, [syncFromStorage]);

    const updateDisplayName = useCallback((name) => {
        const trimmed = String(name ?? '').trim();
        if (!trimmed) return false;

        const current = readStoredUser();
        if (current?.email) {
            localStorage.setItem(`trellis_custom_name_${current.email}`, trimmed);
        } else {
            localStorage.setItem(GUEST_NAME_KEY, trimmed);
        }

        refreshName();
        window.dispatchEvent(new Event('userNameUpdated'));
        return true;
    }, []);

    // Derived from storage whenever `user` changes (and after a name edit), never stale
    const displayName = getDisplayNameForUser(user);

    return {
        user,
        token,
        displayName,
        isSignedIn: Boolean(user && token),
        signIn,
        signOut,
        updateDisplayName,
    };
};
