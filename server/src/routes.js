// Mounts every module's routes under /api
import { Router } from 'express';
import academicTermsRoutes from './modules/academicTerms/academicTerms.routes.js';

const router = Router();

// Each team adds one line per module
router.use('/academic-terms', academicTermsRoutes);

export default router;
