// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import advisingRoutes from './modules/advising/advising.routes.js';
import academicRecordRoutes from './modules/academic-records/academic-records.routes.js';
import schedulePreferenceRoutes from './modules/schedule-preferences/schedule-preferences.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';
import userRoutes from './modules/users/users.routes.js';

import walletRoutes from './modules/wallet/wallet.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/notifications', notificationRoutes);
router.use('/advising', advisingRoutes);
router.use('/academic-records', academicRecordRoutes);
router.use('/schedule-preferences', schedulePreferenceRoutes);
router.use('/students', studentListRoutes);
router.use('/advisors', advisorRoutes);
router.use('/wallets', walletRoutes);
router.use('/users', userRoutes);

export default router;
