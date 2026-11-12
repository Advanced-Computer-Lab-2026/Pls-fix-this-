// Routes: URL + middleware chain, calls the controller (reqs 103-107, 110-114)
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import * as graduationPlansController from './graduation_plans.controller.js';
import {
  createPlanSchema,
  planIdParamsSchema,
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
  graduationPlansController.getPlanningOptions
);
// Req 103: an Advisor creates a student's graduation plan (saved as a private draft)
router.post('/', requireRole('advisor'), validate(createPlanSchema), graduationPlansController.createPlan);
// Req 104: the creating Advisor updates the plan while it is a draft
router.patch(
  '/:planId',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  validate(updatePlanSchema),
  graduationPlansController.updatePlan
);
// Req 105: the creating Advisor deletes the plan while it is a draft (no body)
router.delete(
  '/:planId',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.deletePlan
);
// Req 107: the creating Advisor submits a finished draft for the Coordinator's decision (no body)
router.post(
  '/:planId/submit',
  requireRole('advisor'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.submitPlan
);
// Req 106: one plan. A draft only for its creating Advisor; submitted also for Coordinators;
// accepted also for the student (114). Anyone else gets 404.
router.get(
  '/:planId',
  requireRole('advisor', 'coordinator', 'student'),
  validate(planIdParamsSchema, 'params'),
  graduationPlansController.getPlan
);

export default router;
