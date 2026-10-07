// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
// import courseRoutes from './modules/courses/courses.routes.js';
import scheduleRoutes from './modules/schedules/schedules.routes.js';
<<<<<<< HEAD
import notificationRoutes from './modules/notifications/notifications.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';
import walletRoutes from './modules/wallet/wallet.routes.js';

const router = Router(); // Initialization MUST come first

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/notifications', notificationRoutes);
// Schedules uses full paths (/schedules, /lecture-groups, /students/:id/schedule, ...),
// so it is mounted without a prefix; it must come before /students so that route matches first
router.use(scheduleRoutes);
=======
import publishingRoutes from './modules/publishing/publishing.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';

import walletRoutes from './modules/wallet/wallet.routes.js';
const router = Router(); // Initialization MUST come first

router.use(scheduleRoutes);
router.use(publishingRoutes);
router.use('/notifications', notificationRoutes);

// Each team adds one line per module
router.use('/auth', authRoutes);
>>>>>>> publishing
router.use('/students', studentListRoutes);
router.use('/advisors', advisorRoutes);
router.use('/wallets', walletRoutes);

export default router;
