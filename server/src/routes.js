// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
import courseRoutes from './modules/courses/courses.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import studentListRoutes from './modules/student_list/index.js';
import advisorRoutes from './modules/advisors/routes.js';
import academicTermsRoutes from './modules/academicTerms/academicTerms.routes.js';
import courseOfferingRoutes from './modules/courseOfferings/courseOfferings.routes.js';

import walletRoutes from './modules/wallet/wallet.routes.js';
const router = Router(); // Initialization MUST come first

// ... other module imports
router.use('/notifications', notificationRoutes);

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/students', studentListRoutes);
router.use('/advisors', advisorRoutes);
router.use('/wallets', walletRoutes);
router.use('/courses', courseRoutes);
router.use('/academic-terms', academicTermsRoutes);
router.use('/course-offerings', courseOfferingRoutes);

export default router;