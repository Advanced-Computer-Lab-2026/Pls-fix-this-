// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import courseRoutes from './modules/courses/courses.routes.js';
import scheduleRoutes from './modules/schedules/schedules.routes.js';
import publishingRoutes from './modules/publishing/publishing.routes.js';
import slotChangeRoutes from './modules/slot-changes/slot-changes.routes.js';
import swapRoutes from './modules/swaps/swaps.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import advisingRoutes from './modules/advising/advising.routes.js';
import academicRecordRoutes from './modules/academic-records/academic-records.routes.js';
import schedulePreferenceRoutes from './modules/schedule-preferences/schedule-preferences.routes.js';
import mandatoryRemovalRoutes from './modules/mandatory-removals/mandatory-removals.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';
import advisorLeaveRoutes from './modules/advisor-leaves/advisor-leaves.routes.js';
import userRoutes from './modules/users/users.routes.js';
import academicTermsRoutes from './modules/academicTerms/academicTerms.routes.js';
import courseOfferingRoutes from './modules/courseOfferings/courseOfferings.routes.js';
import eligibleCourseRoutes from './modules/eligible-courses/eligible-courses.routes.js';
import advisingScheduleRoutes from './modules/advisingSchedules/advisingSchedules.routes.js';

import walletRoutes from './modules/wallet/wallet.routes.js';
import paymentRoutes from './modules/payments/payments.routes.js';
import gatewayRoutes from './modules/gateway/gateway.routes.js';
import calendarSyncRoutes from './modules/calendar-sync/calendar-sync.routes.js';
import plannerRoutes from './modules/planner/planner.routes.js';
import extraHoursRoutes from './modules/extra-hours/extra-hours.routes.js';
import activityHistoryRoutes from './modules/activity-history/activity-history.routes.js';
import graduationPlanRoutes from './modules/graduation_plans/graduation_plans.routes.js';
import planRecoveryRoutes from './modules/plan_recovery/plan_recovery.routes.js';
import exitExamRoutes from './modules/exit-exams/exit-exams.routes.js';
import probationWarningRoutes from './modules/probation-warnings/probation-warnings.routes.js';
import deadlineReminderRoutes from './modules/deadline-reminders/deadline-reminders.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import roomBookingRoutes from './modules/room-bookings/room-bookings.routes.js';
import examRoutes from './modules/exams/exams.routes.js';
import chatbotRoutes from './modules/chatbot/chatbot.routes.js';
import conversationRoutes from './modules/conversations/conversations.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/notifications', notificationRoutes);
// Schedules and publishing use full paths (/schedules, /lecture-groups, /offerings/:id/status, ...),
// so they are mounted without a prefix; schedules must come before /students so its route matches first
router.use(scheduleRoutes);
// Advising draft schedules keep their full path (/students/:studentId/draft-schedule), so they
// are mounted without a prefix too, before /students
router.use(advisingScheduleRoutes);
router.use(publishingRoutes);
router.use('/slot-change-requests', slotChangeRoutes);
router.use('/swap-requests', swapRoutes);
router.use('/advising', advisingRoutes);
router.use('/academic-records', academicRecordRoutes);
router.use('/schedule-preferences', schedulePreferenceRoutes);
router.use('/mandatory-removals', mandatoryRemovalRoutes);
router.use('/students', studentListRoutes);
router.use('/advisors', advisorRoutes);
router.use('/advisor-leaves', advisorLeaveRoutes);
router.use('/wallets', walletRoutes);
router.use('/users', userRoutes);
router.use('/courses', courseRoutes);
router.use('/academic-terms', academicTermsRoutes);
router.use('/course-offerings', courseOfferingRoutes);
router.use('/financial-records', paymentRoutes);
router.use('/payments', paymentRoutes);
router.use('/gateway', gatewayRoutes);
router.use('/calendar', calendarSyncRoutes);
router.use('/planner', plannerRoutes);
router.use('/eligible-courses', eligibleCourseRoutes);
router.use('/extra-hours-requests', extraHoursRoutes);
router.use('/activity-history', activityHistoryRoutes);
router.use('/graduation-plans', graduationPlanRoutes);
router.use('/plan-recovery', planRecoveryRoutes);
router.use('/exit-exam-requests', exitExamRoutes);
router.use('/probation-warnings', probationWarningRoutes);
router.use('/deadline-reminders', deadlineReminderRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/room-bookings', roomBookingRoutes);
router.use('/exams', examRoutes);
// The students' help assistant (docs/CHATBOT_IMPLEMENTATION.md)
router.use('/chatbot', chatbotRoutes);
router.use('/conversations', conversationRoutes);

export default router;
