// Mounts every module's routes under /api
import { Router } from 'express';
import advisingRoutes from './modules/advising/advising.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/advising', advisingRoutes);

export default router;
