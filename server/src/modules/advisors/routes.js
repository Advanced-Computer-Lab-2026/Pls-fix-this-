import express from 'express';
import { lookup, add ,remove, assign, mine } from './controller.js';

const router = express.Router();

// TODO: add Team 1's authenticate + a coordinator-only guard when login is ready
router.get('/lookup', lookup);
router.post('/', add);
router.delete('/', remove);
router.put('/students/:studentId', assign);
router.get('/mine', mine);

export default router;