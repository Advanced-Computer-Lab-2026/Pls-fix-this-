// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './wallet.controller.js';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';

const router = Router();

// GET /api/wallets/me
router.get('/me', auth, requireRole('student'), controller.getMyWallet);

export default router;