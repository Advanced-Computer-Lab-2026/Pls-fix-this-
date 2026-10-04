// Mounts every module's routes under /api
import { Router } from 'express';
// import courseRoutes from './modules/courses/courses.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';

const router = Router(); // Initialization MUST come first

// ... other module imports
router.use('/notifications', notificationRoutes);

// Each team adds one line per module, for example:
// router.use('/courses', courseRoutes);

export default router;