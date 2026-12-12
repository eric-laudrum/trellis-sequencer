import { useState, useEffect, useRef, useCallback } from "react";
import * as Tone from 'tone';
import { useSocketManager } from "./useSocketManager.js";
import { useAudioEngine } from "./useAudioEngine.js";


const STOCK_SOUNDS = [
    {
        id: 'stock-sample',
        name: 'Everyday of My Life',
        color: '#ff4444',
        url: 'https://res.cloudinary.com/dwzfulzjm/video/upload/v1790130923/AugustineTwins-EverydayOfMyLife-1967_joey5h.wav',
        chokeGroup: 'none'
    },
    {
        id: 'stock-break',
        name: '80BPM Break',
        color: '#007AFF',
        url: 'https://res.cloudinary.com/dwzfulzjm/video/upload/v1790130915/80_BPM_Side_Stick_Stop_nlh5yo.wav',
        chokeGroup: 'none'
    }
];

export const useSequencer = (
    gridState,
    setGridState,
    socket,
    roomName,
    rows = 4, cols = 4) => {
    const [samples, setSamples] = useState([]);
    const [selectedSampleId, setSelectedSampleId] = useState(null);
    const [activeStep, setActiveStep] = useState(-1);
    const [isPlaying, setIsPlaying] = useState(false);
    const [bpm, setBpm] = useState(120);
    const [lastTriggerTime, setLastTriggerTime] = useState(0);
    const [deleteMode, setDeleteMode] = useState(false);

    const players = useRef({});
    const sampleRef = useRef([]);
    const loadingSampleIds = useRef(new Set());
    const gridRef = useRef(gridState);
    const lastTriggerRef = useRef({ time: 0, offset: 0 });
    const bpmRef = useRef(bpm);
    useEffect(() => { bpmRef.current = bpm; }, [bpm]);

    const tapTimes = useRef([]);
    const [viewingBar, setViewingBar] = useState(0);
    const [isFollowEnabled, setIsFollowEnabled] = useState(true);

    const { shouldIgnoreServer, emitEvent } = useSocketManager(socket, roomName);

    const getSeqStep = useCallback((domIdx) => {
        const stepsPerBar = rows * cols;
        const barOffset = Math.floor(domIdx / stepsPerBar) * stepsPerBar;
        const localIdx = domIdx % stepsPerBar;
        const col = localIdx % cols;
        const domRow = Math.floor(localIdx / cols);
        const seqRow = (rows - 1) - domRow;
        return barOffset + (seqRow * cols) + col;
    }, [rows, cols]);

    const getDomIdx = useCallback((seqStep) => {
        const stepsPerBar = rows * cols;
        const barOffset = Math.floor(seqStep / stepsPerBar) * stepsPerBar;
        const localStep = seqStep % stepsPerBar;
        const col = localStep % cols;
        const seqRow = Math.floor(localStep / cols);
        const domRow = (rows - 1) - seqRow;
        return barOffset + (domRow * cols) + col;
    }, [rows, cols]);


    const stepsPerBar = rows * cols;
    // Derived from the pad array so the bar count can never drift from the grid length
    const numBars = Math.max(1, Math.ceil((gridState?.length || stepsPerBar) / stepsPerBar));

    // Single place to write the whole grid (pads and bar count always stay in sync)
    const commitGrid = useCallback((nextGrid) => {
        gridRef.current = nextGrid;
        setGridState(nextGrid);
        emitEvent('update-entire-grid', {
            grid: nextGrid,
            numBars: Math.max(1, Math.ceil(nextGrid.length / stepsPerBar))
        });
    }, [emitEvent, setGridState, stepsPerBar]);

    // Keep exactly one library entry per sample id (rooms can resend the same sample on join)
    const upsertSample = useCallback((sampleData) => {
        if (!sampleData?.id) return;

        setSamples(prev => {
            const index = prev.findIndex(s => s.id === sampleData.id);
            if (index === -1) return [...prev, sampleData];

            const next = [...prev];
            next[index] = { ...next[index], ...sampleData };
            return next;
        });
    }, []);

    // Loads one sample into the audio engine and the library exactly once
    const addNewPlayer = useCallback(async (sampleData) => {
        if (!sampleData?.id) return;
        // Bail if this sample is already loaded or loading (a room resend must not duplicate it)
        if (players.current[sampleData.id] || loadingSampleIds.current.has(sampleData.id)) return;

        loadingSampleIds.current.add(sampleData.id);

        try {
            console.log(`[AUDIO] Decoding buffer for: ${sampleData.name} ...`);
            const startTime = performance.now();

            const newPlayer = new Tone.Player().toDestination();
            await newPlayer.load(sampleData.url);

            newPlayer.url = sampleData.url;

            players.current[sampleData.id] = newPlayer;

            const duration = (performance.now() - startTime).toFixed(2);
            console.log(`[AUDIO] ${sampleData.name} ready! Load time: ${duration}ms`);

            upsertSample({
                ...sampleData,
                buffer: newPlayer.buffer,
                startTime: sampleData.startTime !== undefined ? sampleData.startTime : 0,
                endTime: sampleData.endTime !== undefined ? sampleData.endTime : newPlayer.buffer.duration * 1000,
                chokeGroup: sampleData.chokeGroup || "none",
                color: sampleData.color || '#f5820a'
            });
        } catch (err) {
            console.error(`[AUDIO] Failed to load ${sampleData.url}:`, err);

            alert(`Audio Decode Error: ${err.message}`);

        } finally {
            loadingSampleIds.current.delete(sampleData.id);
        }
    }, [upsertSample]);

    // Sync refs for audio engine
    useEffect(() => { gridRef.current = gridState; }, [gridState]);
    useEffect(() => { sampleRef.current = samples; }, [samples]);

    {/*
    // Stock sounds
    useEffect(() => {
        const loadStockSounds = async () => {
            const loadedSamples = [];

            for (const sound of STOCK_SOUNDS) {
                if (!players.current[sound.id]) {

                    // Lock it synchronously so the 2nd React render ignores it
                    players.current[sound.id] = "loading";

                    try {
                        const newPlayer = new Tone.Player().toDestination();
                        await newPlayer.load(sound.url);

                        newPlayer.url = sound.url;

                        // Overwrite the "loading" lock with the actual loaded player
                        players.current[sound.id] = newPlayer;

                        loadedSamples.push({
                            ...sound,
                            buffer: newPlayer.buffer,
                            startTime: 0,
                            endTime: newPlayer.buffer.duration * 1000
                        });
                    } catch (err) {
                        // If it fails, remove the lock so it can be retried later if needed
                        delete players.current[sound.id];
                        console.error(`Failed to load stock sound ${sound.name}:`, err);
                    }
                }
            }

            if (loadedSamples.length > 0) {
                setSamples(prev => {
                    // Create an entirely new array for React
                    const next = [...prev];

                    loadedSamples.forEach(loadedData => {
                        const idx = next.findIndex(p => p.id === loadedData.id);
                        if (idx > -1) {
                            // DEEP CLONE the object so WaveformEditor registers the change
                            next[idx] = {
                                ...next[idx],
                                buffer: loadedData.buffer,
                                endTime: loadedData.endTime
                            };
                        } else {
                            next.push(loadedData);
                        }
                    });

                    return next;
                });
            }
        };

        loadStockSounds();
    }, []);
    */}
    // Move only the selected sample family from one pad to another; other samples stay put
    const movePad = useCallback((sourceIndex, targetIndex, familyId = null) => {
        if (sourceIndex === targetIndex) return;

        const current = gridRef.current;
        const sourcePad = current[sourceIndex];
        if (!sourcePad || !sourcePad.isActive) return;

        const readIds = (pad) => (pad?.sampleIds || []).filter(id => typeof id === 'string' && id);
        const sourceIds = readIds(sourcePad);
        const targetPad = current[targetIndex] || { isActive: false, sampleIds: [], userId: null, holds: {} };
        const targetIds = readIds(targetPad);

        const belongsToFamily = (id) => {
            if (!familyId) return true;
            if (id === familyId) return true;
            const sample = sampleRef.current.find(s => s.id === id);
            return Boolean(sample && (sample.id === familyId || sample.parentId === familyId));
        };

        const movingIds = sourceIds.filter(belongsToFamily);
        if (movingIds.length === 0) return;

        const remainingIds = sourceIds.filter(id => !belongsToFamily(id));

        // Holds are stored on the pad where the sample starts, so they move with it
        const remainingHolds = { ...(sourcePad.holds || {}) };
        const movedHolds = {};
        Object.keys(remainingHolds).forEach(id => {
            if (!belongsToFamily(id)) return;
            const holdEnd = remainingHolds[id];
            delete remainingHolds[id];
            if (holdEnd > targetIndex) movedHolds[id] = holdEnd;
        });

        const nextSourcePad = {
            ...sourcePad,
            sampleIds: remainingIds,
            isActive: remainingIds.length > 0,
            userId: remainingIds.length > 0 ? sourcePad.userId : null,
            holds: remainingHolds
        };

        const nextTargetPad = {
            ...targetPad,
            sampleIds: [...targetIds, ...movingIds.filter(id => !targetIds.includes(id))],
            isActive: true,
            userId: socket.id,
            holds: { ...(targetPad.holds || {}), ...movedHolds }
        };

        const next = [...current];
        next[sourceIndex] = nextSourcePad;
        next[targetIndex] = nextTargetPad;

        gridRef.current = next;
        setGridState(next);
        emitEvent('pad-toggle', { index: sourceIndex, newState: nextSourcePad });
        emitEvent('pad-toggle', { index: targetIndex, newState: nextTargetPad });
    }, [emitEvent, setGridState, socket]);

    const triggerSample = useCallback((sampleIdOrArray, time, stepIndex) => {
        const ids = Array.isArray(sampleIdOrArray) ? sampleIdOrArray : [sampleIdOrArray];

        ids.forEach(sampleId => {
            if (!sampleId) return;
            const player = players.current[sampleId];
            const data = sampleRef.current.find(s => s.id === sampleId);

            if (player?.loaded && data) {
                if (data.chokeGroup && data.chokeGroup !== 'none') {
                    sampleRef.current.forEach(otherSample => {
                        if (otherSample.chokeGroup === data.chokeGroup && otherSample.id !== sampleId) {
                            const otherPlayer = players.current[otherSample.id];
                            if (otherPlayer) otherPlayer.stop(time);
                        }
                    });
                }

                const offset = (data.startTime || 0) / 1000;
                let duration = ((data.endTime || (player.buffer.duration * 1000)) / 1000) - offset;

                if (data.playbackMode === 'hold') {
                    const familyId = data.parentId || data.id;
                    let currentStep = stepIndex;

                    let pad = gridRef.current[currentStep];

                    const stepActuallyHasSample = pad?.sampleIds?.some(id => {
                        const s = sampleRef.current.find(x => x.id === id);
                        return s && (s.parentId === familyId || s.id === familyId);
                    });

                    if (!stepActuallyHasSample) {
                        const correctIndex = gridRef.current.findIndex(p => p?.holds?.[familyId] !== undefined);
                        if (correctIndex !== -1) {
                            currentStep = correctIndex;
                            pad = gridRef.current[currentStep];
                        }
                    }

                    const holdEndIndex = pad?.holds?.[familyId];

                    let stepsHeld = 1;
                    if (holdEndIndex !== undefined) {
                        const startSeq = getSeqStep(currentStep);
                        const endSeq = getSeqStep(holdEndIndex);
                        if (endSeq > startSeq) {
                            stepsHeld = (endSeq - startSeq) + 2;
                        }
                    }

                    const currentBPM = bpmRef.current;

                    const stepDurationSeconds = 60 / currentBPM / 2;

                    const requestedHoldSeconds = Math.max(0.01, (stepsHeld * stepDurationSeconds) - 0.02);

                    player.stop(time);

                    player.fadeOut = 0.01;

                    player.start(time, offset, requestedHoldSeconds);

                    console.log(`[AUDIO DEBUG] Holding ${stepsHeld} upward pads at ${currentBPM} BPM = ${requestedHoldSeconds.toFixed(2)}s`);

                    lastTriggerRef.current = { time, offset };
                    setLastTriggerTime(time);
                    return;
                }

                player.fadeOut = 0.05;
                player.start(time, offset, duration);

                lastTriggerRef.current = { time, offset };
                setLastTriggerTime(time);
            }
        });
    }, [getSeqStep]);

    const [isLoopMode, setIsLoopMode] = useState(false);
    const [loopRange, setLoopRange] = useState(null);

    const toggleLoopMode = () => {
        setIsLoopMode(prev => {
            if (prev) setLoopRange(null);
            return !prev;
        });
    };

    const handleLoopPointSelect = useCallback((domIdx) => {
        const seqStep = getSeqStep(domIdx);
        setLoopRange(prev => {
            if (!prev || prev.length === 2) return [seqStep];
            const start = prev[0];
            return [Math.min(start, seqStep), Math.max(start, seqStep)];
        });
    }, [getSeqStep]);


    // Audio Engine Orchestration
    useAudioEngine(
        bpm,
        numBars,
        isPlaying,
        gridRef,
        triggerSample,
        setActiveStep,
        rows,
        cols,
        isLoopMode,
        loopRange
    );

    const updateBpmGlobal = (val) => {
        const safeVal = Number.isFinite(val) ? val : 120;
        const clamped = Math.max(30, Math.min(300, safeVal));
        setBpm(clamped);
        emitEvent('bpm-change', clamped);
    };

    const blankPad = () => ({ isActive: false, sampleIds: [], userId: null, holds: {} });

    // Holds store absolute pad indexes, so they must move when bars are inserted or removed
    const shiftHoldsAfter = useCallback((pad, fromIndex, delta) => {
        if (!pad?.holds || Object.keys(pad.holds).length === 0) return pad;

        const holds = {};
        Object.entries(pad.holds).forEach(([familyId, holdEnd]) => {
            holds[familyId] = holdEnd >= fromIndex ? holdEnd + delta : holdEnd;
        });
        return { ...pad, holds };
    }, []);

    const addBar = useCallback(() => {
        const extraPads = Array.from({ length: rows * cols }, blankPad);
        commitGrid([...gridRef.current, ...extraPads]);
    }, [rows, cols, commitGrid]);

    // Copy a whole bar (pads + holds that stay inside it) and insert the copy after it
    const duplicateBar = useCallback((barIdx) => {
        const current = gridRef.current;
        const barCount = Math.max(1, Math.ceil(current.length / stepsPerBar));
        const sourceBar = Math.max(0, Math.min(barIdx, barCount - 1));
        const barStart = sourceBar * stepsPerBar;
        const barEnd = barStart + stepsPerBar;

        const copy = current.slice(barStart, barEnd).map((pad = {}) => {
            const holds = {};
            Object.entries(pad.holds || {}).forEach(([familyId, holdEnd]) => {
                // Only holds that finish inside the copied bar stay valid
                if (holdEnd >= barStart && holdEnd < barEnd) {
                    holds[familyId] = holdEnd + stepsPerBar;
                }
            });

            return {
                ...pad,
                sampleIds: [...(pad.sampleIds || [])],
                holds,
                isActive: Boolean(pad.isActive)
            };
        });

        commitGrid([
            ...current.slice(0, barEnd).map(pad => shiftHoldsAfter(pad, barEnd, stepsPerBar)),
            ...copy,
            ...current.slice(barEnd).map(pad => shiftHoldsAfter(pad, barEnd, stepsPerBar))
        ]);
    }, [commitGrid, shiftHoldsAfter, stepsPerBar]);

    const deleteBar = useCallback((barIdx) => {
        const current = gridRef.current;
        const barCount = Math.max(1, Math.ceil(current.length / stepsPerBar));
        if (barCount <= 1) return;

        const bar = Math.max(0, Math.min(barIdx, barCount - 1));
        const removedStart = bar * stepsPerBar;
        const removedEnd = removedStart + stepsPerBar;

        const remaining = [...current.slice(0, removedStart), ...current.slice(removedEnd)];

        commitGrid(remaining.map(pad => {
            if (!pad?.holds) return pad;

            const holds = {};
            Object.entries(pad.holds).forEach(([familyId, holdEnd]) => {
                // Drop holds that finished inside the deleted bar
                if (holdEnd >= removedStart && holdEnd < removedEnd) return;
                holds[familyId] = holdEnd >= removedEnd ? holdEnd - stepsPerBar : holdEnd;
            });
            return { ...pad, holds };
        }));
    }, [commitGrid, stepsPerBar]);

    const deleteSample = useCallback((sampleId) => {
        setSamples(prev => prev.filter(s => s.id !== sampleId));

        if (players.current[sampleId]) {
            players.current[sampleId].stop();
            delete players.current[sampleId];
        }

        setGridState(prevGrid => {
            const newGrid = prevGrid.map(pad => {
                const currentIds = (pad.sampleIds || []).filter(id => typeof id === 'string' && id);
                if (!currentIds.includes(sampleId) && currentIds.length === (pad.sampleIds || []).length) return pad;

                const newIds = currentIds.filter(id => id !== sampleId);
                return {
                    ...pad,
                    sampleIds: newIds,
                    isActive: newIds.length > 0
                };
            });

            emitEvent('update-entire-grid', { grid: newGrid, numBars });
            return newGrid;
        });

        setSelectedSampleId(prev => prev === sampleId ? null : prev);

        socket.emit('delete-sample', sampleId);
    }, [emitEvent, numBars, setGridState, socket]);

    const clearPad = useCallback((index)=>{
        setGridState(prevGrid => {
            const newGrid = [...prevGrid];
            newGrid[index] = {isActive: false, sampleId: null};

            emitEvent('update-state', {index, newState: newGrid[index]});
            return newGrid;
        })
    }, [setGridState, emitEvent]);

    const togglePlayback = useCallback(async () => {
        if (Tone.getContext().state !== 'running') await Tone.start();

        const nextState = !isPlaying;

        // Local Audio Control
        if (nextState) {
            Tone.getTransport().start();
        } else {
            Tone.getTransport().pause();
        }

        setIsPlaying(nextState);
        emitEvent('transport-toggle', { isPlaying: nextState });
    }, [isPlaying, emitEvent]);

    const stopAll = useCallback(() => {
        console.log("[LOCAL] Stop all audio... Sending to Room:", roomName);

        // Reset local state immediately
        setIsPlaying(false);
        setActiveStep(-1);

        setLastTriggerTime(0);
        lastTriggerRef.current = { time: 0, offset: 0 };

        Tone.getTransport().stop();
        Tone.getTransport().position = 0;
        Object.values(players.current).forEach(p => p.stop());

        // Tell emit to bypass any manager locks
        if (socket) {
            socket.emit('stop-all-audio', { roomId: roomName });
        }
    }, [socket, roomName]);

    const duplicateSample = useCallback((sampleId, cutTime = null) => {
        const sourceSample = samples.find(s => s.id === sampleId);
        if (!sourceSample) return;

        const newId = crypto.randomUUID();
        const parentId = sourceSample.parentId || sourceSample.id;

        const originalSample = samples.find(s => s.id === parentId) || sourceSample;
        const baseName = originalSample.name;

        const relatedSlices = samples.filter(s => s.parentId === parentId);
        const sliceNumber = relatedSlices.length + 1;

        const newStartTime = cutTime !== null ? cutTime : sourceSample.startTime;
        const newEndTime = sourceSample.buffer ? sourceSample.buffer.duration * 1000 : sourceSample.endTime;

        const duplicatedSample = {
            ...sourceSample,
            id: newId,
            parentId: parentId,
            name: `${baseName}`,
            color: sourceSample.color || '#f1ad36',
            startTime: newStartTime,
            endTime: newEndTime,
        };

        players.current[newId] = players.current[sampleId];
        setSamples(prev => [...prev, duplicatedSample]);

        socket.emit('share-sample', {
            roomId: roomName,
            sampleData: {
                ...duplicatedSample,
                url: sourceSample.url
            }
        });
    }, [samples, roomName, socket]);

    const setSampleColor = (sampleId, color) => {
        setSamples(prev => prev.map(s =>
            s.id === sampleId ? { ...s, color } : s
        ));
        // Sync colour with the room
        emitEvent('update-sample-color', { roomId: roomName, sampleId, color });
    };

    const setPlaybackMode = (sampleId, mode) => {
        setSamples(prev => prev.map(s => s.id === sampleId ? { ...s, playbackMode: mode } : s));
    };

    const setPadHold = useCallback((startIndex, endIndex, sampleId) => {
        const startSeq = getSeqStep(startIndex);
        const endSeq = getSeqStep(endIndex);

        if (endSeq <= startSeq) return;

        setGridState(prev => {
            const next = [...prev];
            const pad = next[startIndex];

            if (!pad) return prev;

            console.log(`[GRID] Saving Upward Hold! Pad ${startIndex} to ${endIndex} for family ${sampleId}`);

            next[startIndex] = {
                ...pad,
                holds: {
                    ...(pad.holds || {}),
                    [sampleId]: endIndex
                }
            };

            emitEvent('pad-toggle', { index: startIndex, newState: next[startIndex] });

            const stepsToClear = endSeq - startSeq;

            for (let i = 1; i <= stepsToClear; i++) {
                const clearSeqIdx = startSeq + i;
                const clearIdx = getDomIdx(clearSeqIdx) % next.length;
                const intermediatePad = next[clearIdx];

                if (intermediatePad) {
                    const currentIds = intermediatePad.sampleIds || (intermediatePad.sampleId ? [intermediatePad.sampleId] : []);

                    if (currentIds.length > 0) {
                        const newIds = currentIds.filter(id => {
                            const s = sampleRef.current.find(x => x.id === id);
                            return !(s && (s.parentId === sampleId || s.id === sampleId));
                        });

                        next[clearIdx] = {
                            ...intermediatePad,
                            sampleIds: newIds,
                            isActive: newIds.length > 0
                        };
                        emitEvent('pad-toggle', { index: clearIdx, newState: next[clearIdx] });
                    }
                }
            }

            return next;
        });
    }, [emitEvent, setGridState, getSeqStep, getDomIdx]);


    const [isUploading, setIsUploading] = useState(false);

    const setSampleStart = (sampleId, newStart) => {
        setSamples(prev => prev.map(s =>
            s.id === sampleId ? { ...s, startTime: newStart } : s
        ));
        if (socket) {
            socket.emit('update-sample-bounds', { roomId: roomName, sampleId, startTime: newStart });
        }
    };

    const setSampleEnd = (sampleId, newEnd) => {
        setSamples(prev => prev.map(s =>
            s.id === sampleId ? { ...s, endTime: newEnd } : s
        ));
        if (socket) {
            socket.emit('update-sample-bounds', { roomId: roomName, sampleId, endTime: newEnd });
        }
    };

    const setChokeGroup = (sampleId, group) => {
        setSamples(prev => prev.map(sample =>
            sample.id === sampleId
                ? { ...sample, chokeGroup: group === 'none' ? null : group }
                : sample
        ));
    };

    const setSampleVolume = (sampleIds, volume) => {
        const ids = Array.isArray(sampleIds) ? sampleIds : [sampleIds];

        setSamples(prev => prev.map(s => ids.includes(s.id) ? { ...s, volume } : s));

        ids.forEach(id => {
            const player = players.current[id];
            if (player) {
                const db = volume <= 0 ? -60 : 20 * Math.log10(volume / 100);
                player.volume.value = db;
            }
        });

        emitEvent('update-sample-volume', { roomId: roomName, sampleIds: ids, volume });
    };

    const playSampleSolo = (id, customTimeMs = null) => {
        const player = players.current[id];
        const sampleData = sampleRef.current.find(s => s.id === id);
        if (player?.loaded) {
            player.stop(); // Prevent audio stacking if they spam click

            const now = Tone.now();
            // Uses the custom clicked time, or falls back to the saved start time
            const offset = customTimeMs !== null ? (customTimeMs / 1000) : ((sampleData.startTime || 0) / 1000);

            player.start(now, offset);
            lastTriggerRef.current = { time: now, offset };
            setLastTriggerTime(now);
        }
    };

    const stopSampleSolo = (id) => {
        const player = players.current[id];
        if (player?.loaded) {
            player.stop();
            lastTriggerRef.current = { time: 0, offset: 0 };
            setLastTriggerTime(0);
        }
    };

    const tapBpm = () => {
        const now = Date.now();
        const newTapTimes = [...tapTimes.current, now].slice(-4);
        tapTimes.current = newTapTimes;
        if (newTapTimes.length > 1) {
            const avg = (newTapTimes[newTapTimes.length - 1] - newTapTimes[0]) / (newTapTimes.length - 1);
            const calculatedBpm = Math.round(60000 / avg);
            updateBpmGlobal(calculatedBpm);
        }
    };

    // Socket Sync
    useEffect(() => {
        if (!socket) return;

        socket.on('update-bpm', (newBpm) => {
            if (shouldIgnoreServer()) return;
            setBpm(newBpm);
        });

        socket.on('sync-entire-grid', ({ grid }) => {
            if (!shouldIgnoreServer()) {
                setGridState(grid);
            }
        });

        socket.on('update-transport', ({ isPlaying: remoteIsPlaying }) => {
            console.log(`[SYNC] Remote transport change: ${remoteIsPlaying ? 'PLAY' : 'PAUSE'}`);
            setIsPlaying(remoteIsPlaying);

            // Start/Stop audio clock
            if (remoteIsPlaying) {
                Tone.getTransport().start();
            } else {
                Tone.getTransport().pause();
            }
        });

        socket.on('update-state', ({ index, newState }) =>{
            if(shouldIgnoreServer()) return;
            console.log(`[SYNC] Updating pad at index ${index}`);
            setGridState(prevGrid => {
                const newGrid = [...prevGrid];
                newGrid[index] = newState;
                return newGrid;
            });
        });

        socket.on('initial-state', async (data) => {
            if (Array.isArray(data.samples)) {
                // A room can list the same sample twice; keep one entry per id
                const uniqueSamples = [...new Map(data.samples.filter(s => s?.id).map(s => [s.id, s])).values()];

                for (const s of uniqueSamples) {
                    const loadedPlayer = players.current[s.id];
                    if (loadedPlayer?.buffer) {
                        upsertSample({ ...s, buffer: loadedPlayer.buffer });
                        continue;
                    }
                    if (loadedPlayer) continue; // still loading

                    // Check if another sample already loaded this URL
                    const existingPlayer = Object.values(players.current).find(p => p.url === s.url);

                    if (existingPlayer?.buffer) {
                        players.current[s.id] = existingPlayer; // reuse!
                        upsertSample({ ...s, buffer: existingPlayer.buffer });
                    } else {
                        await addNewPlayer(s);
                    }
                }
            }
            if (data.grid) setGridState(data.grid);
            if (data.bpm) setBpm(data.bpm);
        });

        socket.on('download-sample', async (sampleData) => {
            if (!sampleData?.id) return;
            console.log(`[RECEIVE] New sample notification: ${sampleData.name}`);

            const existingPlayer = Object.values(players.current).find(p => p.url === sampleData.url);

            if (existingPlayer?.buffer) {
                // Reuse existing buffer/player for the new ID
                players.current[sampleData.id] = existingPlayer;
                upsertSample({
                    ...sampleData,
                    buffer: existingPlayer.buffer,
                    chokeGroup: sampleData.chokeGroup || "none"
                });
            } else {
                await addNewPlayer(sampleData);
            }
        });

        socket.on('sync-stop', () => {
            console.log("[SOCKET] Global Sync-Stop received. Killing all audio.");
            setIsPlaying(false);
            setActiveStep(-1);
            setLastTriggerTime(0);
            lastTriggerRef.current = { time: 0, offset: 0 };
            Tone.getTransport().stop();
            Tone.getTransport().position = 0;
            Tone.getTransport().cancel();

            if (players.current) {
                Object.values(players.current).forEach(p => {
                    if (p && typeof p.stop === 'function') {
                        p.stop();
                    }
                });
            }
        });

        socket.on('update-sample-bounds', ({ sampleId, startTime, endTime }) => {
            if (shouldIgnoreServer()) return;
            setSamples(prev => prev.map(s => {
                if (s.id === sampleId) {
                    return {
                        ...s,
                        ...(startTime !== undefined && { startTime }),
                        ...(endTime !== undefined && { endTime })
                    };
                }
                return s;
            }));
        });

        socket.on('remove-sample', (id) => {
            setSamples(prev => prev.filter(s => s.id !== id));
            if (players.current[id]) {
                players.current[id].stop();
                delete players.current[id];
            }
            setGridState(prevGrid => {
                return prevGrid.map(pad => {
                    const currentIds = pad.sampleIds || [];
                    if (currentIds.includes(id)) {
                        const newIds = currentIds.filter(sampleId => sampleId !== id);
                        return { ...pad, sampleIds: newIds, isActive: newIds.length > 0 };
                    }
                    return pad;
                });
            });
            setSelectedSampleId(prev => prev === id ? null : prev);
        });

        socket.on('update-sample-volume', ({ sampleIds, volume }) => {
            if (shouldIgnoreServer()) return;
            setSamples(prev => prev.map(s => sampleIds.includes(s.id) ? { ...s, volume } : s));

            sampleIds.forEach(id => {
                if (players.current[id]) {
                    const db = volume <= 0 ? -60 : 20 * Math.log10(volume / 100);
                    players.current[id].volume.value = db;
                }
            });
        });

        return () => {
            socket.off('update-bpm');
            socket.off('sync-entire-grid');
            socket.off('update-transport');
            socket.off('update-state');
            socket.off('initial-state');
            socket.off('download-sample');
            socket.off('sync-stop');
            socket.off('update-sample-bounds');
            socket.off('remove-sample');
            socket.off('update-sample-volume');
        };
    }, [socket, shouldIgnoreServer, setGridState, roomName, upsertSample, addNewPlayer ]);

    // Request state only after this hook's listeners are mounted. Pending users
    // cannot request it because the server verifies room membership first.
    useEffect(() => {
        if (socket && roomName) socket.emit('get-initial-state', roomName);
    }, [socket, roomName]);

    const loadFile = async (file) => {
        if (!file.type.startsWith('audio/')) {
            alert("Invalid file type. Please upload an audio file.");
            return;
        }
        if (file.size > 30 * 1024 * 1024) {
            alert("File is too large. Maximum size is 30MB.");
            return;
        }

        console.log(`[UPLOAD] Starting upload for: ${file.name}`);
        setIsUploading(true); // START LOADING

        const formData = new FormData();
        formData.append('file', file);

        const serverUrl = window.location.hostname === 'localhost'
            ? 'http://localhost:4000'
            : 'https://trellis-sequencer.onrender.com';

        try {
            const response = await fetch(`${serverUrl}/upload-sample`, {
                method: 'POST',
                body: formData
            });

            if (!response.ok) throw new Error("Upload failed");

            const data = await response.json();

            console.log("[UPLOAD] Server responded with URL:", data.url);

            const id = crypto.randomUUID();

            const PALETTE = ['#FF3B30', '#FF9500', '#FFCC00', '#4CD964', '#5AC8FA', '#007AFF', '#5856D6', '#FF2D55', '#E040FB'];
            const newColor = PALETTE[Math.floor(Math.random() * PALETTE.length)];

            const sampleDataPayload = { id, url: data.url, name: data.name, color: newColor };

            await addNewPlayer(sampleDataPayload);

            socket.emit('share-sample', {
                roomId: roomName,
                sampleData: sampleDataPayload
            });
            console.log("[SOCKET] Broadcast 'share-sample' sent to server");

        } catch (err) {
            console.error("Upload error:", err);
            alert(`Server Upload Error: ${err.message}`);
        } finally {
            setIsUploading(false); // STOP LOADING
        }
    };

    // Load a saved project into the room: samples, edits and placements
    const applyProject = async (project) => {
        if (!project) return;

        stopAll();

        // Replace the room's current samples with the saved ones
        [...sampleRef.current].forEach(sample => {
            const player = players.current[sample.id];
            if (player) {
                if (typeof player.stop === 'function') player.stop();
                delete players.current[sample.id];
            }
            socket.emit('delete-sample', sample.id);
        });
        setSamples([]);
        setSelectedSampleId(null);

        for (const sample of project.samples || []) {
            await addNewPlayer(sample);
            socket.emit('share-sample', { roomId: roomName, sampleData: sample });
        }

        if (Array.isArray(project.grid) && project.grid.length > 0) {
            const nextBars = Math.max(1, Math.ceil(project.grid.length / stepsPerBar));
            gridRef.current = project.grid;
            setGridState(project.grid);
            emitEvent('update-entire-grid', { grid: project.grid, numBars: nextBars });
        }

        if (project.bpm) updateBpmGlobal(project.bpm);
    };

    // Derived State
    const currentBarIdx = activeStep === -1 ? 0 : Math.floor(activeStep / (rows * cols));

    return {
        movePad,
        deleteMode,
        setDeleteMode,
        clearPad,
        activeStep,
        viewingBar,
        isFollowEnabled,
        isPlaying,
        bpm,
        samples,
        selectedSampleId,
        lastTriggerTime,
        lastTriggerRef,
        numBars,
        currentBarIdx,
        setViewingBar,
        setIsFollowEnabled,
        togglePlayback,
        setSelectedSampleId,
        addBar,
        duplicateBar,
        deleteBar,
        stopAll,
        duplicateSample,
        deleteSample,
        tapBpm,
        loadFile,
        applyProject,
        setBpm: updateBpmGlobal,
        setChokeGroup,
        setSampleStart,
        setSampleEnd,
        setSampleVolume,
        playSampleSolo,
        stopSampleSolo,
        doubleBpm: () => updateBpmGlobal(bpm * 2),
        halfBpm: () => updateBpmGlobal(bpm / 2),
        setSampleColor,
        setPlaybackMode,
        setPadHold,
        isLoopMode,
        loopRange,
        toggleLoopMode,
        handleLoopPointSelect,
        isUploading
        
    };
};