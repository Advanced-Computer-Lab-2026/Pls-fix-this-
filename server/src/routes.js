// Mounts every module's routes under /api
import { Router } from 'express';
import authRoutes from './modules/auth/auth.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/auth', authRoutes);

export default router;
