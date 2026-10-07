import { Router } from 'express';
import * as controller from './notifications.controller.js';
import { auth } from '../../core/middleware/auth.js'; 

const router = Router();

// Apply auth middleware to all notification routes since all stakeholders need to be logged in (Requirement 1)
router.use(auth); 

router.get('/', controller.getNotifications);
router.patch('/:id/read', controller.markAsRead);

export default router;