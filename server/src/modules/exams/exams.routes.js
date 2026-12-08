// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './exams.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  termKindQuerySchema, createExamSchema, updateExamSchema, swapSchema, publishSchema, casesQuerySchema,
  choiceSchema, decisionSchema, timetableQuerySchema, idParamSchema,
} from './exams.validation.js';

const router = Router();
const staff = [auth, requireRole('coordinator', 'administrator')];
const admin = [auth, requireRole('administrator')];
const everyone = [auth, requireRole('student', 'advisor', 'coordinator', 'administrator')];

// Clash cases: a student's own, an advisor's students', every case for staff
router.get('/clashes', ...everyone, validate(casesQuerySchema, 'query'), controller.listCases);
router.get('/clashes/:id', ...everyone, validate(idParamSchema, 'params'), controller.getCase);
router.post('/clashes/:id/choice', auth, requireRole('student', 'advisor'), validate(idParamSchema, 'params'), validate(choiceSchema), controller.chooseOption);
router.patch('/clashes/:id/withdraw', auth, requireRole('student', 'advisor'), validate(idParamSchema, 'params'), controller.withdrawChoice);
router.patch('/clashes/:id/decision', auth, requireRole('coordinator'), validate(idParamSchema, 'params'), validate(decisionSchema), controller.decideCase);

// A student's exam timetable with the clash arrangements (and as a PDF)
router.get('/timetable', ...everyone, validate(timetableQuerySchema, 'query'), controller.getTimetable);
router.get('/timetable/pdf', ...everyone, validate(timetableQuerySchema, 'query'), controller.downloadTimetablePdf);

// The exam schedules (midterms, finals, make-up finals): entered, changed and published by the
// administrator only (also after publishing); coordinators see them and the clash report
router.get('/clash-report', ...staff, validate(termKindQuerySchema, 'query'), controller.getClashReport);
router.get('/swap-check', ...admin, validate(swapSchema, 'query'), controller.checkSwap);
router.post('/swap', ...admin, validate(swapSchema), controller.swapExams);
router.post('/publish', ...admin, validate(publishSchema), controller.publishSchedule);
router.post('/run-reminders', ...staff, controller.runReminders);
router.get('/', ...staff, validate(termKindQuerySchema, 'query'), controller.listExams);
router.post('/', ...admin, validate(createExamSchema), controller.createExam);
router.patch('/:id', ...admin, validate(idParamSchema, 'params'), validate(updateExamSchema), controller.updateExam);
router.delete('/:id', ...admin, validate(idParamSchema, 'params'), controller.deleteExam);

export default router;
