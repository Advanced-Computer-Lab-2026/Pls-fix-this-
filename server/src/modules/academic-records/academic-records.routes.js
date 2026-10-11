// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import * as controller from './academic-records.controller.js';
import { validateStudentId, validateAcademicYear } from './academic-records.validation.js';
import { ROLES } from './academic-records.rules.js';

const router = Router();

// Students reach only their own record; the service checks that per request
router.use(auth, requireRole(ROLES.STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR));
router.use('/:studentId', validateStudentId);

// Req 54: academic history (completed, current and remaining courses)
router.get('/:studentId/history', controller.getAcademicHistory);

// Req 55: attended years, then the transcript of the selected year (?year=2023/2024, sent encoded as 2023%2F2024)
router.get('/:studentId/transcript/years', controller.listAttendedYears);
router.get('/:studentId/transcript', validateAcademicYear, controller.getTranscript);

// Req 56: the same transcript as a PDF download
router.get('/:studentId/transcript/pdf', validateAcademicYear, controller.downloadTranscriptPdf);

export default router;
