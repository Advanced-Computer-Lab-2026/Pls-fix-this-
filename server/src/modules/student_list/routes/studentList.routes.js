import express from 'express';
import { auth } from '../../../core/middleware/auth.js';
import { requireRole } from '../../../core/middleware/requireRole.js';
import { getStudents, getFilterOptions } from '../controllers/studentList.controller.js';

const router = express.Router();

router.get('/filter-options', auth, requireRole('coordinator', 'administrator'), getFilterOptions);
router.get('/', auth, requireRole('coordinator', 'administrator'), getStudents);

export default router;