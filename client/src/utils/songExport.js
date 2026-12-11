// Offline render of the current board, then download it as WAV or MP3.
import * as Tone from 'tone';

const SAMPLE_RATE = 44100;
const STEPS_PER_BEAT = 2; // the sequencer steps on 8th notes ("8n")
const MAX_RENDER_SECONDS = 300;

const getStepDuration = (bpm) => 60 / Math.max(30, Math.min(300, bpm || 120)) / STEPS_PER_BEAT;

const getAudioBuffer = (sample) => {
    const buffer = sample?.buffer;
    if (!buffer) return null;
    if (typeof buffer.get === 'function') return buffer.get();
    return buffer instanceof AudioBuffer ? buffer : null;
};

const getSeqStep = (domIdx, rows, cols) => {
    const stepsPerBar = rows * cols;
    const barOffset = Math.floor(domIdx / stepsPerBar) * stepsPerBar;
    const localIdx = domIdx % stepsPerBar;
    const col = localIdx % cols;
    const domRow = Math.floor(localIdx / cols);
    const seqRow = (rows - 1) - domRow;
    return barOffset + (seqRow * cols) + col;
};

const getAudioDurationMs = (sample) => {
    if (sample.endTime !== undefined && sample.endTime !== null) return sample.endTime;
    const buffer = getAudioBuffer(sample);
    return buffer ? buffer.duration * 1000 : 0;
};

const buildSequence = ({ rows, cols, numBars, loopRange }) => {
    const stepsPerBar = rows * cols;

    if (loopRange && loopRange.length === 2) {
        const [startSeq, endSeq] = loopRange;
        const steps = [];
        for (let step = startSeq; step <= endSeq; step++) steps.push(step);
        return steps;
    }

    const totalSteps = stepsPerBar * Math.max(1, numBars || 1);
    return Array.from({ length: totalSteps }, (_, step) => step);
};

const buildEvents = ({ samples, grid, bpm, numBars, rows, cols, loopRange }) => {
    const stepsPerBar = rows * cols;
    const stepDuration = getStepDuration(bpm);
    const sampleById = new Map((samples || []).map(sample => [sample.id, sample]));
    const events = [];

    buildSequence({ rows, cols, numBars, loopRange }).forEach((seqStep) => {
        const currentBar = Math.floor(seqStep / stepsPerBar);
        const stepInBar = seqStep % stepsPerBar;
        const col = stepInBar % cols;
        const flippedRow = (rows - 1) - Math.floor(stepInBar / cols);
        const gridIndex = (currentBar * stepsPerBar) + (flippedRow * cols) + col;

        const cell = grid?.[gridIndex];
        if (!cell?.isActive) return;

        const sampleIds = cell.sampleIds?.length ? cell.sampleIds : (cell.sampleId ? [cell.sampleId] : []);

        sampleIds.forEach((sampleId) => {
            const sample = sampleById.get(sampleId);
            const buffer = getAudioBuffer(sample);
            if (!sample || !buffer) return;

            const offset = Math.max(0, (sample.startTime || 0) / 1000);
            if (offset >= buffer.duration) return;

            let duration = Math.max(0.01, (getAudioDurationMs(sample) / 1000) - offset);

            // Hold mode stretches the sample over the pads it was dragged across
            const familyId = sample.parentId || sample.id;
            const holdEndIndex = cell.holds?.[familyId];
            if (holdEndIndex !== undefined) {
                const holdSteps = getSeqStep(holdEndIndex, rows, cols) - getSeqStep(gridIndex, rows, cols);
                if (holdSteps > 0) {
                    duration = Math.max(duration, ((holdSteps + 2) * stepDuration) - 0.02);
                }
            }

            events.push({
                time: seqStep * stepDuration,
                offset,
                duration: Math.min(duration, buffer.duration - offset),
                gain: (sample.volume !== undefined ? sample.volume : 100) / 100,
                chokeGroup: sample.chokeGroup && sample.chokeGroup !== 'none' ? sample.chokeGroup : null,
                buffer,
            });
        });
    });

    return { events, stepDuration };
};

/**
 * Renders the whole board offline and returns an AudioBuffer.
 */
export const renderSong = async ({ samples, grid, bpm, numBars, rows, cols, loopRange }) => {
    const { events } = buildEvents({ samples, grid, bpm, numBars, rows, cols, loopRange });

    if (events.length === 0) {
        throw new Error('Add samples to the board before downloading.');
    }

    const endTime = Math.max(...events.map(event => event.time + event.duration));
    const duration = Math.min(MAX_RENDER_SECONDS, Math.max(0.5, endTime + 0.25));
    const frameCount = Math.ceil(duration * SAMPLE_RATE);

    const context = new OfflineAudioContext(2, frameCount, SAMPLE_RATE);
    const chokeSources = {};

    events
        .sort((a, b) => a.time - b.time)
        .forEach((event) => {
            const source = context.createBufferSource();
            source.buffer = event.buffer;

            const gainNode = context.createGain();
            gainNode.gain.value = event.gain;
            source.connect(gainNode).connect(context.destination);

            // Samples in the same choke group cut each other off, as they do live
            if (event.chokeGroup && chokeSources[event.chokeGroup]) {
                chokeSources[event.chokeGroup].stop(Math.max(event.time, 0));
            }
            if (event.chokeGroup) chokeSources[event.chokeGroup] = source;

            source.start(event.time, event.offset, event.duration);
        });

    return context.startRendering();
};

const floatToInt16 = (channelData) => {
    const output = new Int16Array(channelData.length);
    for (let i = 0; i < channelData.length; i++) {
        const clamped = Math.max(-1, Math.min(1, channelData[i]));
        output[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return output;
};

const writeAscii = (view, offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
};

export const encodeWav = (audioBuffer) => {
    const channels = Math.min(2, audioBuffer.numberOfChannels);
    const length = audioBuffer.length;
    const bytesPerSample = 2;
    const blockAlign = channels * bytesPerSample;
    const buffer = new ArrayBuffer(44 + (length * blockAlign));
    const view = new DataView(buffer);
    const channelData = [];
    for (let ch = 0; ch < channels; ch++) channelData.push(audioBuffer.getChannelData(ch));

    writeAscii(view, 0, 'RIFF');
    view.setUint32(4, 36 + (length * blockAlign), true);
    writeAscii(view, 8, 'WAVE');
    writeAscii(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, audioBuffer.sampleRate, true);
    view.setUint32(28, audioBuffer.sampleRate * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeAscii(view, 36, 'data');
    view.setUint32(40, length * blockAlign, true);

    let offset = 44;
    for (let i = 0; i < length; i++) {
        for (let ch = 0; ch < channels; ch++) {
            const sample = Math.max(-1, Math.min(1, channelData[ch][i]));
            view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
            offset += 2;
        }
    }

    return new Blob([buffer], { type: 'audio/wav' });
};

export const encodeMp3 = async (audioBuffer) => {
    const { Mp3Encoder } = await import('@breezystack/lamejs');

    const channels = Math.min(2, audioBuffer.numberOfChannels);
    const encoder = new Mp3Encoder(channels, audioBuffer.sampleRate, 192);
    const left = floatToInt16(audioBuffer.getChannelData(0));
    const right = channels > 1 ? floatToInt16(audioBuffer.getChannelData(1)) : null;

    const blockSize = 1152;
    const chunks = [];

    for (let i = 0; i < left.length; i += blockSize) {
        const leftChunk = left.subarray(i, i + blockSize);
        const encoded = right
            ? encoder.encodeBuffer(leftChunk, right.subarray(i, i + blockSize))
            : encoder.encodeBuffer(leftChunk);
        if (encoded.length > 0) chunks.push(new Int8Array(encoded));
    }

    const tail = encoder.flush();
    if (tail.length > 0) chunks.push(new Int8Array(tail));

    return new Blob(chunks, { type: 'audio/mpeg' });
};

export const downloadBlob = (blob, fileName) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};

export const exportSongFile = async ({ format = 'wav', fileName = 'trellis-song', ...rest }) => {
    if (Tone.getContext().state !== 'running') {
        await Tone.start().catch(() => {});
    }

    const rendered = await renderSong(rest);
    const isMp3 = format === 'mp3';
    const blob = isMp3 ? await encodeMp3(rendered) : encodeWav(rendered);

    const safeName = String(fileName || 'trellis-song')
        .replace(/[^a-z0-9-_]+/gi, '-')
        .replace(/^-+|-+$/g, '') || 'trellis-song';
    const fullName = `${safeName}.${isMp3 ? 'mp3' : 'wav'}`;

    downloadBlob(blob, fullName);
    return fullName;
};
