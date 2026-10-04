// Mounts every module's routes under /api
import { Router } from 'express';
import advisingRoutes from './modules/advising/advising.routes.js';
import academicRecordRoutes from './modules/academic-records/academic-records.routes.js';
import schedulePreferenceRoutes from './modules/schedule-preferences/schedule-preferences.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/advising', advisingRoutes);
router.use('/academic-records', academicRecordRoutes);
router.use('/schedule-preferences', schedulePreferenceRoutes);

export default router;
