// Routes: URL + middleware chain, calls the controller
// No logic here, only which checks run before which controller.
import { Router } from 'express';
import { validate } from '../../core/middleware/validate.js';
// auth: must be logged in (sets req.user); requireRole: req.user.role must match
import { auth, requireRole } from '../../core/middleware/auth.js';
import { uploadCsv } from '../../core/middleware/uploadFile.js';
import { createCourseSchema, listCoursesQuerySchema, idParamSchema } from './courses.validation.js';
import * as controller from './courses.controller.js';

const router = Router();

// Administrator creates a course in the catalogue
// Order matters: logged in (401) -> administrator (403) -> valid body (400) -> controller
router.post('/', auth, requireRole('administrator'), validate(createCourseSchema), controller.createCourse);

// Req 128: Administrator imports many courses from a CSV file (form field "file").
// The rows are checked in the service, since they arrive inside the file and not as a JSON body.
router.post('/import', auth, requireRole('administrator'), uploadCsv('file'), controller.importCourses);

// Any logged-in user can view the catalogue and a course's details
router.get('/', auth, validate(listCoursesQuerySchema, 'query'), controller.listCourses);
router.get('/:id', auth, validate(idParamSchema, 'params'), controller.getCourse);

export default router;
