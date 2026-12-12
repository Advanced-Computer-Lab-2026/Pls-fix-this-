// Semester planner (students): how busy each week of the current term is. Mounted at /api/planner.
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import * as controller from './planner.controller.js';

const router = Router();

router.get('/me', auth, requireRole('student'), controller.getMySemesterLoad); // no input -> no validate

export default router;
