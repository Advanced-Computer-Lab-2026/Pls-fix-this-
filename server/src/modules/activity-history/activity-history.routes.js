// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './activity-history.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema, exportQuerySchema, studentIdParamsSchema } from './activity-history.validation.js';

const router = Router();

router.use(auth, requireRole('coordinator', 'administrator'));

// Global history page: req 123 list, req 124 filters, req 125 search, req 126 export
router.get('/', validate(listQuerySchema, 'query'), controller.listActivity);
router.get('/export', validate(exportQuerySchema, 'query'), controller.exportActivity);

// From a student's advising details: the same, for that student only
const student = validate(studentIdParamsSchema, 'params');
router.get('/students/:studentId', student, validate(listQuerySchema, 'query'), controller.listStudentActivity);
router.get('/students/:studentId/export', student, validate(exportQuerySchema, 'query'), controller.exportStudentActivity);

export default router;