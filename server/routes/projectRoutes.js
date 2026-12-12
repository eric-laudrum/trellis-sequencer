// projectRoutes.js
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

const Project = require('../models/Project');
const { MAX_SAVED_PROJECTS } = require('../models/Project');
const verifyToken = require('../middleware/verifyToken');

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const summarize = (project) => ({
    id: project._id,
    name: project.name,
    roomId: project.roomId,
    bpm: project.bpm,
    numBars: project.numBars,
    sampleCount: project.samples.length,
    chatCount: project.chat.length,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
});

const readProjectPayload = (body = {}) => {
    const name = String(body.name ?? '').trim();
    if (!name) return { error: 'Enter a project name.' };
    if (name.length > 60) return { error: 'Project names must be 60 characters or fewer.' };

    return {
        payload: {
            name,
            roomId: String(body.roomId ?? ''),
            bpm: Number.isFinite(Number(body.bpm)) ? Number(body.bpm) : 120,
            numBars: Number.isFinite(Number(body.numBars)) ? Number(body.numBars) : 1,
            grid: Array.isArray(body.grid) ? body.grid : [],
            samples: Array.isArray(body.samples) ? body.samples : [],
            chat: Array.isArray(body.chat) ? body.chat : [],
        },
    };
};

// -- List the signed-in user's saved projects --
router.get('/', verifyToken, async (req, res) => {
    try {
        const projects = await Project.find({ owner: req.user._id }).sort({ updatedAt: -1 });
        res.json({
            projects: projects.map(summarize),
            limit: MAX_SAVED_PROJECTS,
        });
    } catch (err) {
        console.error('PROJECT LIST FAILED:', err.message);
        res.status(500).json({ error: 'Could not load your projects.' });
    }
});

// -- Save a new project (or overwrite one you own) --
router.post('/', verifyToken, async (req, res) => {
    const { payload, error } = readProjectPayload(req.body);
    if (error) return res.status(400).json({ error });

    try {
        const projectId = req.body?.id;

        if (projectId) {
            if (!isValidId(projectId)) return res.status(400).json({ error: 'Invalid project id.' });

            const existing = await Project.findOneAndUpdate(
                { _id: projectId, owner: req.user._id },
                payload,
                { new: true }
            );
            if (!existing) return res.status(404).json({ error: 'Project not found.' });

            return res.json({ project: summarize(existing) });
        }

        const savedCount = await Project.countDocuments({ owner: req.user._id });
        if (savedCount >= MAX_SAVED_PROJECTS) {
            return res.status(409).json({
                error: `You can save up to ${MAX_SAVED_PROJECTS} projects. Delete one to free a slot.`,
                limit: MAX_SAVED_PROJECTS,
            });
        }

        const created = await Project.create({ ...payload, owner: req.user._id });
        res.status(201).json({ project: summarize(created) });
    } catch (err) {
        console.error('PROJECT SAVE FAILED:', err.message);
        res.status(500).json({ error: 'Could not save this project.' });
    }
});

// -- Load one project --
router.get('/:id', verifyToken, async (req, res) => {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid project id.' });

    try {
        const project = await Project.findOne({ _id: req.params.id, owner: req.user._id });
        if (!project) return res.status(404).json({ error: 'Project not found.' });

        res.json({
            project: {
                ...summarize(project),
                grid: project.grid,
                samples: project.samples,
                chat: project.chat,
            },
        });
    } catch (err) {
        console.error('PROJECT LOAD FAILED:', err.message);
        res.status(500).json({ error: 'Could not load this project.' });
    }
});

// -- Delete a project --
router.delete('/:id', verifyToken, async (req, res) => {
    if (!isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid project id.' });

    try {
        const removed = await Project.findOneAndDelete({ _id: req.params.id, owner: req.user._id });
        if (!removed) return res.status(404).json({ error: 'Project not found.' });

        res.json({ status: 'deleted', id: removed._id });
    } catch (err) {
        console.error('PROJECT DELETE FAILED:', err.message);
        res.status(500).json({ error: 'Could not delete this project.' });
    }
});

module.exports = router;
module.exports.MAX_SAVED_PROJECTS = MAX_SAVED_PROJECTS;
