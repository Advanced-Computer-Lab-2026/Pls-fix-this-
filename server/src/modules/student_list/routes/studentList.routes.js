import express from 'express';
import requireStaffRole from '../middleware/requireStaffRole.js';
import { getStudents, getFilterOptions } from '../controllers/studentList.controller.js';

// TEMPORARY: mock auth until Team 1's middleware is ready.
// When it is ready, replace this line with:
//   import { authenticate } from '../../auth/auth.middleware.js';   (adjust the path/name)
import { authenticate } from '../middleware/mockAuth.js';

const router = express.Router();

router.get('/filter-options', authenticate, requireStaffRole, getFilterOptions);
router.get('/', authenticate, requireStaffRole, getStudents);

export default router;