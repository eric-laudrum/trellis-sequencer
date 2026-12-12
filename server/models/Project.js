// Project.js

const mongoose = require('mongoose');

const MAX_SAVED_PROJECTS = 3;

const projectSchema = new mongoose.Schema({

    owner: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    name: {
        type: String,
        required: true,
        trim: true,
        maxlength: 60,
    },
    roomId: {
        type: String,
        default: '',
    },
    bpm: {
        type: Number,
        default: 120,
    },
    numBars: {
        type: Number,
        default: 1,
    },
    // Grid cells keep the exact shape the sequencer produces (sampleIds, holds, ...)
    grid: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },
    // Sample metadata only, audio stays in Cloudinary behind sample.url
    samples: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },
    chat: {
        type: [mongoose.Schema.Types.Mixed],
        default: [],
    },

}, { timestamps: true });

module.exports = mongoose.model('Project', projectSchema);
module.exports.MAX_SAVED_PROJECTS = MAX_SAVED_PROJECTS;
