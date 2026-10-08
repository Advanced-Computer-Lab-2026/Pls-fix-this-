import express from 'express';
import { list, lookup, add, remove, assign, mine } from './controller.js';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';

const router = express.Router();

router.get('/', auth, requireRole('coordinator'), list);
router.get('/lookup', auth, requireRole('coordinator'), lookup);
router.post('/', auth, requireRole('coordinator'), add);
router.delete('/', auth, requireRole('coordinator'), remove);
router.put('/students/:studentId', auth, requireRole('coordinator'), assign);
router.get('/mine', auth, requireRole('student'), mine);

export default router;