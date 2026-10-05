import express from 'express';
import { auth } from '../../../core/middleware/auth.js';
import { requireRole } from '../../../core/middleware/requireRole.js';
import { getStudents, getStudentById, getFilterOptions } from '../controllers/studentList.controller.js';

const router = express.Router();

// '/filter-options' must stay above '/:id', or Express would read "filter-options" as an id.
router.get('/filter-options', auth, requireRole('coordinator', 'administrator'), getFilterOptions);
router.get('/', auth, requireRole('coordinator', 'administrator'), getStudents);
router.get('/:id', auth, requireRole('coordinator', 'administrator'), getStudentById);

export default router;