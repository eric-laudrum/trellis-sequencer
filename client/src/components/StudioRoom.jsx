// StudioRoom.jsx
import React, { useState, useEffect, useRef, useCallback } from "react";
import TrellisGrid  from './TrellisGrid.jsx';
import SampleSidebar from "./SampleSidebar.jsx";
import WaveformEditor from "./WaveformEditor.jsx";
import { useSequencer } from "../hooks/useSequencer.js";
import { useUser } from "../hooks/useUser.js";
import { deleteProject, listProjects, loadProject, saveProject } from "../utils/projectApi.js";
import { exportSongFile } from "../utils/songExport.js";
import ChatPanel from "./ChatPanel.jsx";
import HelpButton from "./HelpModal.jsx";
import AuthModal from "./AuthModal.jsx";

import "../styles/StudioRoom.css";

// Same fallback the uploader uses, so saved projects work on the deployed site too
const BACKEND_URL = import.meta.env.VITE_BACKEND_URL
    || (window.location.hostname === 'localhost'
        ? 'http://localhost:4000'
        : 'https://trellis-sequencer.onrender.com');

export default function StudioRoom({ room, socket, onLeave }) {
    const roomName = room.id;

    const [padCount, setPadCount] = useState(64); // 8x8

    const [gridState, setGridState] = useState(
        Array.from({ length: 64 }, () => ({ isActive: false, sampleIds: [], userId: null }))
    );

    const gridDimension = Math.sqrt(padCount);

    const {
        activeStep,
        numBars,
        currentBarIdx,
        isPlaying,
        bpm,
        samples,
        selectedSampleId,
        lastTriggerTime,
        lastTriggerRef,
        togglePlayback,
        setSelectedSampleId,
        addBar,
        duplicateBar,
        deleteBar,
        duplicateSample,
        stopAll,
        loadFile,
        tapBpm,
        setBpm,
        playSampleSolo,
        stopSampleSolo,
        setSampleVolume,
        setSampleStart,
        setSampleEnd,
        setSampleColor,
        setChokeGroup,
        deleteMode,
        setDeleteMode,
        deleteSample,
        setPlaybackMode,
        setPadHold,
        movePad,
        isLoopMode,
        loopRange,
        toggleLoopMode,
        handleLoopPointSelect,
        isUploading,
        applyProject,

    } = useSequencer(gridState, setGridState, socket, roomName, gridDimension, gridDimension);

    const [isEditingBpm, setIsEditingBpm] = useState(false);
    const [tempBpm, setTempBpm] = useState(bpm);
    const [viewedBar, setViewedBar] = useState(0);
    const [followPlayhead, setFollowPlayhead] = useState(true);
    const [editTool, setEditTool] = useState('cursor');

    const [isRecording, setIsRecording] = useState(false);
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);

    const [showProfile, setShowProfile] = useState(false);
    const [pendingRequests, setPendingRequests] = useState([]);
    const [accessError, setAccessError] = useState('');
    const [copyLabel, setCopyLabel] = useState('COPY');

    useEffect(() => {
        const onJoinRequest = (request) => {
            setPendingRequests(current => [
                ...current.filter(item => item.id !== request.id),
                request,
            ]);
        };
        const onRequestResolved = ({ requestId }) => {
            setPendingRequests(current => current.filter(request => request.id !== requestId));
        };

        socket.on('join-request', onJoinRequest);
        socket.on('join-request-resolved', onRequestResolved);
        return () => {
            socket.off('join-request', onJoinRequest);
            socket.off('join-request-resolved', onRequestResolved);
        };
    }, [socket]);

    const updateAccess = (access) => {
        setAccessError('');
        socket.emit('update-room-access', { roomId: room.id, access }, response => {
            if (response?.status === 'error') setAccessError(response.message);
        });
    };

    const respondToJoin = (requestId, approved) => {
        setAccessError('');
        socket.emit('respond-to-join', { roomId: room.id, requestId, approved }, response => {
            if (response?.status === 'error') setAccessError(response.message);
        });
    };

    const copyRoomCode = async () => {
        try {
            await navigator.clipboard.writeText(room.id);
            setCopyLabel('COPIED');
        } catch {
            setCopyLabel('COPY FAILED');
        }
        window.setTimeout(() => setCopyLabel('COPY'), 1500);
    };

    const accessDescription = room.access === 'locked'
        ? 'New guests need host approval.'
        : room.access === 'invisible'
            ? 'Unlisted. Share the room number with guests.'
            : 'Listed in the lobby and open to everyone.';

    const PRESET_COLORS = [
        '#a52421', '#fc3a2e', '#fb940b', '#fdc403',
        '#fbaca5', '#ff7069', '#ffecb8', '#cdf9e8',
        '#5f8dff', '#333bd1', '#90a321', '#46bc91',
        '#8e72ba', '#4b257a', '#046345', '#fc622b'
    ];
    const [isColorPickerOpen, setIsColorPickerOpen] = useState(false);
    const pickerRef = useRef(null);


    const { user, token, displayName, isSignedIn, signIn, signOut, updateDisplayName } = useUser();
    const [nameDraftOverride, setNameDraftOverride] = useState(null);
    const [showAuthModal, setShowAuthModal] = useState(false);

    const nameDraft = nameDraftOverride ?? displayName;

    const [userColor] = useState(() => {
        const storedColor = localStorage.getItem('trellis_guest_color');
        if (storedColor) return storedColor;

        const colors = ['#FF6B6B', '#FFB347', '#FFCE54', '#A0D468', '#4FC1E9', '#5D9CEC', '#AC92EC', '#EC87C0', '#F5D76E'];
        const newColor = colors[Math.floor(Math.random() * colors.length)];
        localStorage.setItem('trellis_guest_color', newColor);
        return newColor;
    });

    const toggleRecording = async () => {
        if (isRecording) {
            if (mediaRecorderRef.current) {
                mediaRecorderRef.current.stop();
            }
            setIsRecording(false);
        } else {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                const mediaRecorder = new MediaRecorder(stream);
                mediaRecorderRef.current = mediaRecorder;
                audioChunksRef.current = [];

                mediaRecorder.ondataavailable = (e) => {
                    if (e.data.size > 0) audioChunksRef.current.push(e.data);
                };

                mediaRecorder.onstop = () => {
                    const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                    const file = new File([audioBlob], `Recording-${Math.floor(Math.random() * 10000)}.webm`, { type: 'audio/webm' });
                    loadFile(file);
                    stream.getTracks().forEach(track => track.stop());
                };

                mediaRecorder.start();
                setIsRecording(true);
            } catch (err) {
                console.error(err);
            }
        }
    };


    useEffect(() => {
        const handleClickOutside = (event) => {
            if (pickerRef.current && !pickerRef.current.contains(event.target)) {
                setIsColorPickerOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);


    // Auto-follow logic
    useEffect(() => {
        if (followPlayhead) {
            setViewedBar(currentBarIdx);
        }
    }, [currentBarIdx, followPlayhead]);

    useEffect(() => {
        setTempBpm(bpm);
    }, [bpm]);

    const displayBar = Math.max(0, viewedBar);
    const startIndex = displayBar * padCount;
    const visiblePads = gridState ? gridState.slice(startIndex, startIndex + padCount) : [];

    const handleBarClick = (index) => {
        setFollowPlayhead(false);
        setViewedBar(index);
    };

    // Duplicate the bar being viewed and jump to the copy
    const handleDuplicateBar = () => {
        duplicateBar(displayBar);
        setFollowPlayhead(false);
        setViewedBar(displayBar + 1);
    };

    const commitBpm = () => {
        const newVal = Number(tempBpm);
        if (!isNaN(newVal)) setBpm(newVal);
        setIsEditingBpm(false);
    };

    const handleToggle = (index) => {
        if (isLoopMode && (!loopRange || loopRange.length < 2)) {
            handleLoopPointSelect(index);
            return;
        }

        if (deleteMode) {
            setGridState(prev => {
                const next = [...prev];
                const clearedPad = { isActive: false, sampleIds: [], userId: null, holds: {} };
                next[index] = clearedPad;
                socket.emit('pad-toggle', { index, newState: clearedPad });
                return next;
            });
            return;
        }

        if (!selectedSampleId) {
            alert("Select a sample from the library");
            return;
        }

        setGridState(prev => {
            const next = [...prev];
            const pad = next[index] || { isActive: false, sampleIds: [], userId: null };

            // Ignore legacy junk ids (older rooms stored an empty array as sampleId)
            let currentIds = (pad.sampleIds || []).filter(id => typeof id === 'string' && id);
            if (currentIds.length === 0 && typeof pad.sampleId === 'string') currentIds = [pad.sampleId];

            let newIds = [...currentIds];
            const updatedPad = { ...pad };

            if (newIds.includes(selectedSampleId)) {
                newIds = newIds.filter(id => id !== selectedSampleId);
                const familyId = currentSample ? (currentSample.parentId || currentSample.id) : selectedSampleId;
                if (updatedPad.holds) {
                    updatedPad.holds = { ...updatedPad.holds };
                    delete updatedPad.holds[familyId];
                }
            } else {
                newIds.push(selectedSampleId);
            }

            updatedPad.isActive = newIds.length > 0;
            updatedPad.sampleIds = newIds;
            updatedPad.userId = newIds.length > 0 ? socket.id : null;
            delete updatedPad.sampleId;

            next[index] = updatedPad;
            socket.emit('pad-toggle', { index, newState: updatedPad });

            return next;
        });
    };

    /* Assign a sample dragged from the library onto a pad */
    const handleDropSample = (sampleId, index) => {
        if (!sampleId) return;

        setGridState(prev => {
            const next = [...prev];
            const pad = next[index] || { isActive: false, sampleIds: [], userId: null };

            let currentIds = (pad.sampleIds || []).filter(id => typeof id === 'string' && id);
            if (currentIds.length === 0 && typeof pad.sampleId === 'string') currentIds = [pad.sampleId];

            if (currentIds.includes(sampleId)) return prev;

            const updatedPad = {
                ...pad,
                isActive: true,
                sampleIds: [...currentIds, sampleId],
                userId: socket.id
            };
            delete updatedPad.sampleId;

            next[index] = updatedPad;
            socket.emit('pad-toggle', { index, newState: updatedPad });

            return next;
        });
    };

    /* ----- User settings: saved projects, chat, song download ----- */
    const [projects, setProjects] = useState([]);
    const [projectLimit, setProjectLimit] = useState(3);
    const [projectName, setProjectName] = useState('');
    const [includeChat, setIncludeChat] = useState(false);
    const [projectStatus, setProjectStatus] = useState('');
    const [projectBusy, setProjectBusy] = useState(false);
    const [restoredChat, setRestoredChat] = useState(null);
    const [exportFormat, setExportFormat] = useState('wav');
    const chatMessagesRef = useRef([]);

    const handleChatMessages = useCallback((messages) => {
        chatMessagesRef.current = messages;
    }, []);

    const refreshProjects = useCallback(async (authToken = token) => {
        if (!authToken) return;
        try {
            const data = await listProjects(BACKEND_URL, authToken);
            setProjects(data.projects || []);
            setProjectLimit(data.limit || 3);
        } catch (err) {
            setProjectStatus(err.message);
        }
    }, [token]);

    const openProfile = () => {
        setShowProfile(true);
        setNameDraftOverride(null);
        if (isSignedIn) refreshProjects();
    };

    const handleNameSave = () => {
        if (updateDisplayName(nameDraft)) {
            setNameDraftOverride(null);
            setProjectStatus('Screen name updated.');
        }
    };

    const handleSignOut = () => {
        signOut();
        setProjects([]);
        setProjectStatus('Signed out.');
    };

    const handleSaveProject = async () => {
        if (!isSignedIn) return;
        setProjectStatus('');
        setProjectBusy(true);

        try {
            const sampleData = samples.map((sample) => {
                const saved = { ...sample };
                delete saved.buffer; // audio is reloaded from sample.url
                return saved;
            });

            // Older messages arrive again when a saved project is reloaded, so keep one copy
            const chatData = [];
            if (includeChat) {
                const seen = new Set();
                chatMessagesRef.current.forEach(message => {
                    const key = `${message.userName || message.user}|${message.timestamp}|${message.text}`;
                    if (seen.has(key)) return;
                    seen.add(key);
                    chatData.push(message);
                });
            }

            const data = await saveProject(BACKEND_URL, token, {
                name: projectName.trim() || `${room.name} ${new Date().toLocaleDateString()}`,
                roomId: room.id,
                bpm,
                numBars,
                grid: gridState,
                samples: sampleData,
                chat: chatData,
            });

            setProjectName('');
            setProjectStatus(`Saved “${data.project.name}”.`);
            await refreshProjects();
        } catch (err) {
            setProjectStatus(err.message);
        } finally {
            setProjectBusy(false);
        }
    };

    const handleLoadProject = async (projectId) => {
        setProjectBusy(true);
        setProjectStatus('');
        try {
            const data = await loadProject(BACKEND_URL, token, projectId);
            setRestoredChat(data.project.chat?.length ? data.project.chat : null);
            await applyProject(data.project);
            setProjectStatus(`Loaded “${data.project.name}”.`);
        } catch (err) {
            setProjectStatus(err.message);
        } finally {
            setProjectBusy(false);
        }
    };

    const handleDeleteProject = async (projectId) => {
        setProjectBusy(true);
        setProjectStatus('');
        try {
            await deleteProject(BACKEND_URL, token, projectId);
            setProjectStatus('Project deleted.');
            await refreshProjects();
        } catch (err) {
            setProjectStatus(err.message);
        } finally {
            setProjectBusy(false);
        }
    };

    const handleDownloadSong = async () => {
        setProjectBusy(true);
        setProjectStatus('');
        try {
            const fileName = await exportSongFile({
                format: exportFormat,
                fileName: room.name || `trellis-room-${room.id}`,
                samples,
                grid: gridState,
                bpm,
                numBars,
                rows: gridDimension,
                cols: gridDimension,
                loopRange: isLoopMode ? loopRange : null,
            });
            setProjectStatus(`Downloaded ${fileName}.`);
        } catch (err) {
            setProjectStatus(err.message || 'Could not export audio.');
        } finally {
            setProjectBusy(false);
        }
    };

    const currentSample = samples.find(s => s.id === selectedSampleId);

    const selectedFamilyId = currentSample ? (currentSample.parentId || currentSample.id) : null;


    return (
        <div className='app-container'>
            <div className="room-header">
                <h1 className='main-title'>STUDIO: {room.name}</h1>
                <div style={{display: 'flex', gap: '15px', alignItems: 'center'}}>
                    <HelpButton />
                    {!isSignedIn && (
                        <button
                            className="settings-btn"
                            onClick={() => setShowAuthModal(true)}
                            title="Log in or create an account to save projects"
                        >
                            SIGN IN
                        </button>
                    )}
                    <button
                        className="settings-btn"
                        style={{display: 'flex', alignItems: 'center', gap: '8px', border: `1px solid ${userColor}`}}
                        onClick={openProfile}
                        title="Open user settings"
                    >
                        <div style={{width: '12px', height: '12px', borderRadius: '50%', backgroundColor: userColor}}/>
                        {displayName}
                    </button>
                    <button className="settings-btn" onClick={onLeave}>← EXIT</button>
                </div>
            </div>

            <section className="room-access-panel" aria-label="Room privacy">
                <div className="room-number">
                    ROOM # <strong>{room.id}</strong>
                    <button type="button" className="copy-code-btn" onClick={copyRoomCode}>{copyLabel}</button>
                </div>
                {room.isHost ? (
                    <label className="host-access-control">
                        <span className="host-label">HOST</span>
                        <select value={room.access} onChange={event => updateAccess(event.target.value)} aria-label="Room privacy setting">
                            <option value="public">Public</option>
                            <option value="locked">Locked</option>
                            <option value="invisible">Invisible</option>
                        </select>
                    </label>
                ) : (
                    <span className="host-label">{room.access.toUpperCase()} ROOM</span>
                )}
                <span className="access-description">{accessDescription}</span>
                {accessError && <p className="access-error" role="alert">{accessError}</p>}

                {room.isHost && pendingRequests.length > 0 && (
                    <div className="pending-requests" aria-label="Pending join requests">
                        {pendingRequests.map(request => (
                            <div className="pending-request" key={request.id}>
                                <span><strong>{request.name}</strong> wants to join</span>
                                <button type="button" className="approve-btn" onClick={() => respondToJoin(request.id, true)}>APPROVE</button>
                                <button type="button" className="deny-btn" onClick={() => respondToJoin(request.id, false)}>DENY</button>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            {/* -- Profile Pop Up Window -- */}
            {showProfile && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    backgroundColor: 'rgba(0,0,0,0.8)', zIndex: 1000,
                    display: 'flex', justifyContent: 'center', alignItems: 'center'
                }}>
                    <div style={{
                        backgroundColor: '#1a1a1a', padding: '30px', borderRadius: '8px',
                        border: '1px solid #333', width: '460px', maxWidth: '92%',
                        maxHeight: '88vh', overflowY: 'auto'
                    }}>

                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px'}}>
                            <h2 style={{margin: 0, color: '#f5820a', fontSize: '1.1rem'}}>USER SETTINGS</h2>
                            <button
                                onClick={() => setShowProfile(false)}
                                style={{background: 'none', border: 'none', color: '#666', fontSize: '18px', cursor: 'pointer'}}
                            >
                                ✕
                            </button>
                        </div>

                        <div style={{marginBottom: '10px', color: '#888', fontSize: '0.85rem'}}>
                            {isSignedIn ? `Signed in as ${user?.email}` : 'Guest session — sign in to save projects.'}
                        </div>

                        <div style={{marginBottom: '20px'}}>
                            <label style={{display: 'block', marginBottom: '8px', color: '#888', fontSize: '0.9rem'}}>
                                Screen Name
                            </label>
                            <div style={{display: 'flex', gap: '8px'}}>
                                <input
                                    type="text"
                                    value={nameDraft}
                                    onChange={(e) => setNameDraftOverride(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleNameSave()}
                                    style={{
                                        flex: 1, padding: '10px', backgroundColor: '#0a0a0a',
                                        border: '1px solid #444', color: '#fff', borderRadius: '4px'
                                    }}
                                />
                                <button className="settings-btn" onClick={handleNameSave}>SAVE</button>
                            </div>
                        </div>

                        {/* Saved projects */}
                        <div style={{
                            marginBottom: '20px', padding: '15px', backgroundColor: '#0a0a0a',
                            borderRadius: '4px', border: '1px solid #222'
                        }}>
                            <p style={{margin: '0 0 10px 0', color: '#888', fontSize: '0.9rem'}}>
                                SAVED PROJECTS ({projects.length}/{projectLimit})
                            </p>

                            {isSignedIn ? (
                                <>
                                    <div style={{display: 'flex', gap: '8px', marginBottom: '10px'}}>
                                        <input
                                            type="text"
                                            placeholder={`${room.name} ${new Date().toLocaleDateString()}`}
                                            value={projectName}
                                            onChange={(e) => setProjectName(e.target.value)}
                                            maxLength={60}
                                            style={{
                                                flex: 1, padding: '8px', backgroundColor: '#000',
                                                border: '1px solid #444', color: '#fff', borderRadius: '4px'
                                            }}
                                        />
                                        <button className="settings-btn" onClick={handleSaveProject} disabled={projectBusy}>
                                            SAVE
                                        </button>
                                    </div>

                                    <label style={{display: 'flex', alignItems: 'center', gap: '8px', color: '#888', fontSize: '0.8rem', marginBottom: '12px'}}>
                                        <input
                                            type="checkbox"
                                            checked={includeChat}
                                            onChange={(e) => setIncludeChat(e.target.checked)}
                                        />
                                        Include chat messages
                                    </label>

                                    {projects.length === 0 ? (
                                        <p style={{color: '#555', fontSize: '0.8rem', margin: 0}}>No projects saved yet.</p>
                                    ) : (
                                        <div style={{display: 'flex', flexDirection: 'column', gap: '8px'}}>
                                            {projects.map(project => (
                                                <div key={project.id} className="saved-project-row">
                                                    <div style={{flex: 1, minWidth: 0}}>
                                                        <div className="saved-project-name">{project.name}</div>
                                                        <div className="saved-project-meta">
                                                            {new Date(project.updatedAt).toLocaleString()} · {project.sampleCount} sample(s)
                                                            {project.chatCount > 0 ? ` · ${project.chatCount} chat` : ''}
                                                        </div>
                                                    </div>
                                                    <button
                                                        className="settings-btn"
                                                        onClick={() => handleLoadProject(project.id)}
                                                        disabled={projectBusy}
                                                    >
                                                        LOAD
                                                    </button>
                                                    <button
                                                        className="settings-btn saved-project-delete"
                                                        onClick={() => handleDeleteProject(project.id)}
                                                        disabled={projectBusy}
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <button
                                    className="settings-btn"
                                    style={{backgroundColor: '#f5820a', color: '#000', border: 'none'}}
                                    onClick={() => setShowAuthModal(true)}
                                >
                                    SIGN IN TO SAVE
                                </button>
                            )}
                        </div>

                        {/* Download the song */}
                        <div style={{
                            marginBottom: '20px', padding: '15px', backgroundColor: '#0a0a0a',
                            borderRadius: '4px', border: '1px solid #222'
                        }}>
                            <p style={{margin: '0 0 10px 0', color: '#888', fontSize: '0.9rem'}}>DOWNLOAD SONG</p>
                            <div style={{display: 'flex', gap: '8px', alignItems: 'center'}}>
                                <select
                                    value={exportFormat}
                                    onChange={(e) => setExportFormat(e.target.value)}
                                    className="group-select"
                                    style={{padding: '8px', backgroundColor: '#000', border: '1px solid #444', color: '#fff', borderRadius: '4px'}}
                                >
                                    <option value="wav">WAV (lossless)</option>
                                    <option value="mp3">MP3 (192 kbps)</option>
                                </select>
                                <button className="settings-btn" onClick={handleDownloadSong} disabled={projectBusy}>
                                    {projectBusy ? 'WORKING…' : 'DOWNLOAD'}
                                </button>
                            </div>
                            <p style={{margin: '8px 0 0', color: '#555', fontSize: '0.75rem'}}>
                                Renders the board offline
                                {isLoopMode && loopRange?.length === 2
                                    ? ' (loop range only).'
                                    : ` (${numBars} bar${numBars === 1 ? '' : 's'}).`}
                            </p>
                        </div>

                        {projectStatus && (
                            <p style={{margin: '0 0 15px 0', color: '#f1ad36', fontSize: '0.85rem'}}>{projectStatus}</p>
                        )}

                        <div style={{display: 'flex', justifyContent: 'space-between', gap: '10px'}}>
                            {isSignedIn ? (
                                <button className="settings-btn" onClick={handleSignOut}>LOG OUT</button>
                            ) : (
                                <button className="settings-btn" onClick={() => setShowAuthModal(true)}>SIGN IN</button>
                            )}
                            <button
                                className="settings-btn"
                                onClick={() => setShowProfile(false)}
                                style={{backgroundColor: '#f1ad36', color: '#000', border: 'none'}}
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showAuthModal && (
                <AuthModal
                    backendUrl={BACKEND_URL}
                    onClose={() => setShowAuthModal(false)}
                    onLoginSuccess={(userData) => {
                        signIn(userData);
                        setShowAuthModal(false);
                        setProjectStatus('Signed in.');
                        refreshProjects(window.localStorage.getItem('trellis_token'));
                    }}
                />
            )}


            <div className="seq-header">
                {currentSample ? (
                    <div className="sample-settings">

                        <div className="sample-control-strip">
                            <span className="value-display">{currentSample.name}</span>

                            <div className="color-picker-container" ref={pickerRef}>
                                <button
                                    className="active-color-btn"
                                    style={{backgroundColor: currentSample.color || '#f1ad36'}}
                                    onClick={() => setIsColorPickerOpen(!isColorPickerOpen)}
                                    title="Change color"
                                />

                                {isColorPickerOpen && (
                                    <div className="color-picker-presets">
                                        {PRESET_COLORS.map(color => (
                                            <button
                                                key={color}
                                                className="preset-swatch"
                                                style={{backgroundColor: color}}
                                                onClick={() => {
                                                    setSampleColor(currentSample.id, color);
                                                    setIsColorPickerOpen(false);
                                                }}
                                                title={color}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Start Time Input */}
                            <div className="sample-setting setting-start">
                                <span style={{fontSize: '10px', color: 'gray', marginRight: '5px'}}>START</span>
                                <input
                                    type="number"
                                    className="inline-input"
                                    value={Math.round(currentSample.startTime || 0)}
                                    onChange={(e) => setSampleStart(currentSample.id, Number(e.target.value))}
                                />
                            </div>

                            {/* End Time Input */}
                            <div className="sample-setting setting-end">
                                <span style={{fontSize: '10px', color: 'gray', marginRight: '5px'}}>END</span>
                                <input
                                    type="number"
                                    className="inline-input"
                                    value={Math.round(currentSample.endTime || (currentSample.buffer ? currentSample.buffer.duration * 1000 : 1000))}
                                    onChange={(e) => setSampleEnd(currentSample.id, Number(e.target.value))}
                                />
                            </div>

                            {/* Choke Group Selector */}
                            <div className="sample-setting choke-select setting-choke">
                                <span style={{fontSize: '10px', color: 'gray', marginRight: '5px'}}>CHOKE</span>
                                <select
                                    className="group-select"
                                    value={currentSample.chokeGroup || "none"}
                                    onChange={(e) => setChokeGroup(currentSample.id, e.target.value)}
                                >
                                    <option value="none">-</option>
                                    <option value="1">1</option>
                                    <option value="2">2</option>
                                    <option value="3">3</option>
                                    <option value="4">4</option>
                                    <option value="5">5</option>
                                    <option value="6">6</option>
                                    <option value="7">7</option>
                                    <option value="8">8</option>
                                </select>
                            </div>

                            {/* Mode Selector */}
                            <div className="sample-setting choke-select setting-mode" id="mode-select">
                                <span style={{fontSize: '10px', color: 'gray', marginRight: '5px'}}>MODE</span>
                                <select
                                    className="group-select"
                                    value={currentSample.playbackMode || "oneshot"}
                                    onChange={(e) => setPlaybackMode(currentSample.id, e.target.value)}
                                >
                                    <option value="oneshot">One-Shot</option>
                                    <option value="hold">Hold</option>
                                </select>
                            </div>

                            {/* Tool Toggle */}
                            <div className="sample-setting choke-select setting-tool">
                                <span style={{fontSize: '10px', color: 'gray', marginRight: '5px'}}>TOOL</span>
                                <div className="tool-toggle-group">
                                    <button
                                        className={`tool-btn ${editTool === 'cursor' ? 'active' : ''}`}
                                        onClick={() => setEditTool('cursor')}
                                        title="Move Start/End Markers"
                                    >
                                        👆
                                    </button>
                                    <button
                                        className={`tool-btn ${editTool === 'scissors' ? 'active' : ''}`}
                                        onClick={() => setEditTool('scissors')}
                                        title="Slice / Add New Cut"
                                    >
                                        ✂️
                                    </button>
                                </div>
                            </div>
                        </div>

                        {(() => {
                            // Collect all start markers for pads sharing this audio buffer
                            const siblingMarkers = samples
                                .filter(s => s.buffer === currentSample.buffer)
                                .map(s => s.startTime || 0);

                            return (
                                <WaveformEditor
                                    buffer={currentSample.buffer}
                                    color={currentSample.color || '#f1ad36'}
                                    startTime={currentSample.startTime || 0}
                                    endTime={currentSample.endTime || (currentSample.buffer ? currentSample.buffer.duration * 1000 : 1000)}
                                    sliceMarkers={siblingMarkers}
                                    editTool={editTool}
                                    onUpdateStart={(val) => setSampleStart(currentSample.id, val)}
                                    onUpdateEnd={(val) => setSampleEnd(currentSample.id, val)}
                                    isPlaying={isPlaying}
                                    lastTriggerTime={lastTriggerTime}
                                    lastTriggerRef={lastTriggerRef}
                                    onSlice={(cutTime) => {
                                        duplicateSample(currentSample.id, cutTime);
                                    }}
                                    onPreview={(clickTime) => playSampleSolo(currentSample.id, clickTime)}
                                />
                            );
                        })()}
                    </div>
                ) : (
                    <div style={{padding: '20px', color: '#666', textAlign: 'center'}}>
                        Select a sample from the library to edit
                    </div>
                )}
            </div>

            <div className="seq-main">
                <SampleSidebar
                    samples={samples}
                    duplicateSample={duplicateSample}
                    deleteSample={deleteSample}
                    onSetChokeGroup={setChokeGroup}
                    selectedId={selectedSampleId}
                    onSelect={setSelectedSampleId}
                    onUpload={(e) => e.target.files[0] && loadFile(e.target.files[0])}
                    onPlaySolo={playSampleSolo}
                    onStopSolo={stopSampleSolo}
                    onVolumeChange={setSampleVolume}
                    isRecording={isRecording}
                    onToggleRecording={toggleRecording}
                    isUploading={isUploading}
                />

                <div className="sequencer-column">
                    <div className="bar-controls-row">
                        <div className="bar-navigation-utils">

                            <button
                                className={`follow-btn ${isLoopMode ? 'on' : ''}`}
                                onClick={toggleLoopMode}
                            >
                                🔁
                            </button>
                            <button
                                className={`follow-btn ${deleteMode ? 'on' : ''}`}
                                onClick={() => setDeleteMode(!deleteMode)}
                            >
                                🗑
                            </button>
                        </div>

                        <div className="bar-navigation-pages">
                            <button
                                className={`follow-btn ${followPlayhead ? 'on' : ''}`}
                                onClick={() => setFollowPlayhead(!followPlayhead)}
                            >
                                FOLLOW
                            </button>
                            {Array.from({length: numBars || 1}).map((_, i) => (
                                <div key={i} className="bar-btn-wrapper">
                                    <button
                                        onClick={() => handleBarClick(i)}
                                        className={`bar-btn ${displayBar === i ? 'viewing' : ''} ${(currentBarIdx || 0) === i ? 'playing' : ''}`}
                                    >
                                        {i + 1}
                                    </button>
                                    {numBars > 1 && (
                                        <button className="delete-bar-btn" onClick={() => deleteBar(i)}>×</button>
                                    )}
                                </div>
                            ))}
                            <button
                                className="add-bar-btn"
                                onClick={handleDuplicateBar}
                                title={`Duplicate bar ${displayBar + 1}`}
                                style={{fontSize: '0.6rem', fontWeight: 'bold'}}
                            >
                                DUP
                            </button>
                            <button className="add-bar-btn" onClick={addBar}>+</button>
                        </div>
                    </div>

                    <div className="grid-and-controls-wrapper">
                        <div className="grid-container">
                            {(() => {
                                let localLoopRange = null;
                                if (loopRange && loopRange.length === 2) {
                                    const [startSeq, endSeq] = loopRange;
                                    const barStartSeq = displayBar * padCount;
                                    const barEndSeq = barStartSeq + padCount - 1;

                                    const visStart = Math.max(startSeq, barStartSeq);
                                    const visEnd = Math.min(endSeq, barEndSeq);

                                    if (visStart <= visEnd) {
                                        localLoopRange = [visStart - barStartSeq, visEnd - barStartSeq];
                                    }
                                } else if (loopRange && loopRange.length === 1) {
                                    const startSeq = loopRange[0];
                                    const barStartSeq = displayBar * padCount;
                                    const barEndSeq = barStartSeq + padCount - 1;
                                    if (startSeq >= barStartSeq && startSeq <= barEndSeq) {
                                        localLoopRange = [startSeq - barStartSeq, startSeq - barStartSeq];
                                    }
                                }

                                return (
                                    <TrellisGrid
                                        gridState={visiblePads}
                                        activeStep={currentBarIdx === displayBar ? activeStep % padCount : -1}
                                        onToggle={(localIdx) => handleToggle(localIdx + startIndex)}
                                        onMovePad={(sourceLocalIdx, targetLocalIdx) => movePad(sourceLocalIdx + startIndex, targetLocalIdx + startIndex, selectedFamilyId)}
                                        padCount={padCount}
                                        samples={samples}
                                        selectedFamilyId={selectedFamilyId}
                                        onSetHold={(startIdx, endIdx, famId) => setPadHold(startIdx + startIndex, endIdx + startIndex, famId)}
                                        onDropSample={(sampleId, localIdx) => handleDropSample(sampleId, localIdx + startIndex)}
                                        localLoopRange={localLoopRange}
                                        padOffset={startIndex}
                                    />
                                );
                            })()}
                        </div>

                        <div className='play-controls' style={{display: 'flex', alignItems: 'center', gap: '15px'}}>
                            <button className={`play-button ${isPlaying ? 'pause' : 'start'}`} onClick={togglePlayback}>
                                {isPlaying ? '⏸︎' : '▶'}
                            </button>
                            <button className="stop-button" onClick={stopAll}>⏹</button>

                            <div className="bpm-controls">
                                <button className="settings-btn" onClick={tapBpm}>
                                    TAP
                                </button>
                                {isEditingBpm ? (
                                    <input
                                        type="number"
                                        className="inline-input"

                                        value={tempBpm}
                                        onChange={(e) => setTempBpm(e.target.value)}
                                        onBlur={commitBpm}
                                        onKeyDown={(e) => e.key === 'Enter' && commitBpm()}
                                        autoFocus
                                    />
                                ) : (
                                    <span
                                        style={{
                                            cursor: 'pointer',
                                            fontFamily: 'monospace',
                                            fontSize: '1.2rem',
                                            color: '#f5820a',
                                            fontWeight: 'bold'
                                        }}
                                        onClick={() => setIsEditingBpm(true)}
                                        title="Click to edit BPM"
                                    >
                                        {Math.round(bpm)} BPM
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                <ChatPanel
                    socket={socket}
                    roomName={roomName}
                    userName={displayName}
                    userColor={userColor}
                    restoredMessages={restoredChat}
                    onMessagesChange={handleChatMessages}
                />
            </div>
        </div>
    );
}