// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
// import courseRoutes from './modules/courses/courses.routes.js';
<<<<<<< HEAD
import scheduleRoutes from './modules/schedules/schedules.routes.js';
const router = Router();

// Each team adds one line per module, for example:
// router.use('/courses', courseRoutes);
router.use(scheduleRoutes);

=======
import notificationRoutes from './modules/notifications/notifications.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';

import walletRoutes from './modules/wallet/wallet.routes.js';
const router = Router(); // Initialization MUST come first

// ... other module imports
router.use('/notifications', notificationRoutes);
>>>>>>> dev

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/students', studentListRoutes);
router.use('/advisors', advisorRoutes);
router.use('/wallets', walletRoutes);

export default router;