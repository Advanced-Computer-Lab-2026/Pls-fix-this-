// Mounts every module's routes under /api
import { Router } from 'express';
// import courseRoutes from './modules/courses/courses.routes.js';

const router = Router();

// Each team adds one line per module, for example:
// router.use('/courses', courseRoutes);

export default router;
