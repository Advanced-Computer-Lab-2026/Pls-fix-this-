import express from 'express';
import { lookup, add } from './controller.js';

const router = express.Router();

// TODO: add Team 1's authenticate + a coordinator-only guard when login is ready
router.get('/lookup', lookup);
router.post('/', add);

export default router;