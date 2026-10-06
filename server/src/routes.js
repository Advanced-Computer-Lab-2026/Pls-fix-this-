// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';
// import courseRoutes from './modules/courses/courses.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import walletRoutes from './modules/wallets/wallet.routes.js';
const router = Router(); // Initialization MUST come first

// ... other module imports
router.use('/notifications', notificationRoutes);

// Each team adds one line per module
router.use('/auth', authRoutes);
router.use('/wallets', walletRoutes);

export default router;