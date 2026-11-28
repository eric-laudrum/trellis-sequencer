import React, { useState, useEffect } from 'react';
import '../styles/HelpModal.css';

const HELP_SECTIONS = [
  {
    title: 'Samples',
    items: [
      { label: 'Upload / Record', desc: 'Upload or record a sample (WAV, MP3).' },
      { label: 'Select', desc: 'Click a sample to load it into the waveform editor.' },
    ],
  },
  {
    title: 'Waveform Editor',
    items: [
      { label: 'Start / End Time', desc: 'Drag the red start line or blue end line on the waveform, or manually enter the times.' },
      { label: 'Pad Colour', desc: 'Choose from 1–16 preset colours to identify and distinguish samples.' },
      { label: 'Choke', desc: 'Assign a choke group. Samples in the same group will cut off each other’s audio.' },
      { label: 'Mode — One Shot', desc: 'Plays from start until completion or choked. Click a grid cell to trigger.' },
      { label: 'Mode — Hold', desc: 'Plays only while held. Click the starting grid cell and drag to the end point.' },
      { label: 'Tool — Pointer', desc: 'Drag start and end points.' },
      { label: 'Tool — Scissors', desc: 'Click anywhere on the waveform to slice a new sample chop / start time.' },
      { label: 'Zoom', desc: 'Use + / - to zoom, Reset for full view, or hold Shift and drag across the map to zoom into a selection.' },
    ],
  },
  {
    title: 'Sample Library',
    items: [
      { label: 'Edit Volume', desc: 'Adjust the volume bar in the sample list. Hold Shift to select and edit multiple samples at once.' },
      { label: 'Play', desc: 'Preview the sample audio.' },
      { label: '+', desc: 'Duplicate the sample.' },
      { label: 'x', desc: 'Delete samples from the sequencer.' },
    ],
  },
  {
    title: 'Sequence / Grid',
    items: [
      { label: 'Placement', desc: 'Select a sample and click on the grid to place triggers. Each sample displays on its own board with numbered chops.' },
      { label: 'Repeat / Loop', desc: 'Activate and click start and end points on the grid to loop a specific section.' },
      { label: 'Trash', desc: 'Activate to clear all sounds from a pad.' },
      { label: 'Follow', desc: 'Automatically switches view to the active grid when using multiple sequences. Deselect to stay locked on the current grid.' },
      { label: 'Play / Stop', desc: 'Plays from position 1 (or loop start). Stop halts playback and cuts all active audio.' },
      { label: 'Tap', desc: 'Click at least twice to set the BPM.' },
    ],
  },
  {
    title: 'Chat',
    items: [
      { label: '+ / -   ', desc: 'Expand or collapse the chat panel.' },
    ],
  },
];

export default function HelpButton() {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleGlobalClose = () => setIsOpen(false);
    const timer = setTimeout(() => {
      window.addEventListener('click', handleGlobalClose);
    }, 0);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('click', handleGlobalClose);
    };
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-label="How it works"
        title="How it works"
        className="help-icon-btn"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="help-icon-svg"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4" />
          <path d="M12 8h.01" />
        </svg>
      </button>

      {isOpen && (
        <div className="help-popup-overlay">
          <div className="help-popup-window">
            <div className="help-popup-header">
              <h2>How It Works</h2>
              <span className="help-close-hint">Click anywhere to close</span>
            </div>

            <div className="help-popup-body">
              {HELP_SECTIONS.map((section) => (
                <div key={section.title} className="help-section">
                  <h3>{section.title}</h3>
                  <ul>
                    {section.items.map((item) => (
                      <li key={item.label}>
                        <strong>{item.label}:</strong> {item.desc}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}