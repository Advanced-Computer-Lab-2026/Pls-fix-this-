// Routes: URL + middleware chain, calls the controller (reqs 103-107, 110-114)
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import * as graduationPlansController from './graduation_plans.controller.js';
import {
  createPlanSchema,
  decisionSchema,
  listQuerySchema,
  planIdParamsSchema,
  planningQuerySchema,
  studentIdParamsSchema,
  updatePlanSchema,
} from './graduation_plans.validation.js';

const router = Router();

router.use(auth);

// Req 103: the plan's terms, credit-hour limits and remaining courses, before creating it
router.get(
  '/students/:studentId/planning',
  requireRole('advisor'),
  validate(studentIdParamsSchema, 'params'),
  validate(planningQuerySchema, 'query'),
  graduationPlansController.getPlanningOptions
);
// Req 103: the student's assigned Advisor creates their graduation plan (saved as a private draft)
router.post('/', requireRole('advisor'), validate(createPlanSchema), graduationPlansController.createPlan);
// Req 110: submitted plans (never private drafts). Coordinator: all of them. Advisor: the ones
// they submitted and the ones of the students assigned to them.
// Reqs 111-112: ?search=&status=&advisor=&from=&to=
router.get(
  '/',
  requireRole('advisor', 'coordinator'),
  validate(listQuerySchema, 'query'),
  graduationPlansController.listPlans
);
// Req 114: the logged-in student's accepted plan (before /:planId, so "mine" is not read as an id)
router.get('/mine', requireRole('student'), graduationPlansController.getMyPlan);
// Req 113: the Coordinator accepts or rejects a submitted plan, with a response note
router.post(
  '/:planId/decision',
  requireRole('coordinator'),
  validate(planIdParamsSchema, 'params'),
  validate(decisionSchema),
  graduationPlansController.decidePlan
);
// Req 104: the assigned Advisor updates the plan (and its added semesters) while it is a draft
router.patch(
  '/:planId',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  validate(updatePlanSchema),
  graduationPlansController.updatePlan
);
// Req 105: the assigned Advisor deletes the plan while it is a draft (no body)
router.delete(
  '/:planId',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.deletePlan
);
// Req 107: the assigned Advisor submits a finished draft for the Coordinator's decision (no body)
router.post(
  '/:planId/submit',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.submitPlan
);
// Req 106: one plan. A draft only for the student's assigned Advisor; submitted also for Coordinators;
// accepted also for the student (114). Anyone else gets 404.
router.get(
  '/:planId',
  requireRole('advisor', 'coordinator', 'student'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.getPlan
);

export default router;
