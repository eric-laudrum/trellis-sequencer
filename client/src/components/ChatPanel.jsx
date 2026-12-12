import React, { useState, useEffect, useRef, useMemo } from "react";
import "../styles/ChatPanel.css";

export default function ChatPanel({ socket, roomName, userName, userColor, restoredMessages, onMessagesChange }) {

    const [ messages, setMessages ] = useState([]);
    const [ collapsed, setCollapsed ] = useState(window.innerWidth <= 850);

    const [ input, setInput ] = useState("");
    const scrollRef = useRef(null);

    // Chat loaded from a saved project is shown alongside live messages
    const visibleMessages = useMemo(() => {
        const history = Array.isArray(restoredMessages) ? restoredMessages : [];
        return history.length > 0 ? [...history, ...messages] : messages;
    }, [restoredMessages, messages]);

    useEffect(() => {
        if (onMessagesChange) onMessagesChange(visibleMessages);
    }, [visibleMessages, onMessagesChange]);


    // Listen for messages
    useEffect(() => {
        if (!socket) return;

        const handleMessage = (message) => {
            setMessages((prev) => [...prev, message]);
        };

        socket.on('chat-message', handleMessage);

        return () => {
            socket.off('chat-message', handleMessage);
        };
    }, [socket]);



    // Send a message
    const sendMessage = (event) => {
        event.preventDefault();
        if(!input.trim() || !socket?.id) return;

        const messageData = {
            roomName,
            text: input,
            user: socket.id.substring(0, 5),
            userName: userName,
            userColor: userColor,
            timestamp: new Date().toLocaleTimeString([],
                { hour: '2-digit', minute: '2-digit' }),
        };

        socket.emit('send-message', messageData);
        setMessages((prevMessages) => [...prevMessages, messageData]);
        setInput('');
    };

    return(
        <div className={`chat-panel ${collapsed ? 'collapsed' : ''}`}>

            <div className="chat-header" onClick={() => setCollapsed(!collapsed)}>
                <h2 className="chat-title">
                    {collapsed ? "" : "CHAT PANEL"}
                </h2>
                <button className="collapse-toggle">
                    {collapsed ? "+" : "-"}
                </button>
            </div>


            {/* Conditionally render the body based on state */}
            {!collapsed && (
                <>
                    <div className="messages" ref={scrollRef}>
                        {visibleMessages.map((message, index) => (
                            <div key={index} className="message">
                                <span className="chat-user" style={{color: message.userColor || '#f5820a'}}>
                                    [{message.userName || message.user}]
                                </span>
                                <span className="chat-text">{message.text}</span>
                            </div>
                        ))}
                    </div>
                    <form onSubmit={sendMessage} className="chat-input-area">
                        <input
                            value={input}
                            onChange={(event) => setInput(event.target.value)}
                            placeholder="Enter Your Message"
                        />
                        <button type="submit">→</button>
                    </form>
                </>
            )}
        </div>
    )
}