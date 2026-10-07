// Mounts every module's routes under /api
import { Router } from 'express';
// import courseRoutes from './modules/courses/courses.routes.js';
import scheduleRoutes from './modules/schedules/schedules.routes.js';
import publishingRoutes from './modules/publishing/publishing.routes.js';

const router = Router();

// Each team adds one line per module, for example:
// router.use('/courses', courseRoutes);
router.use(scheduleRoutes);
router.use(publishingRoutes);


export default router;
