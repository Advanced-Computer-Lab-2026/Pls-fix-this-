// Routes: advisor chat (/api/conversations). Only advising students and advisors; every
// conversation is private to its student and advisor (checked in the service).
import { Router } from 'express';
import * as controller from './conversations.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { idParamsSchema, messageParamsSchema, messageSchema, messagesQuerySchema, openSchema } from './conversations.validation.js';

const router = Router();
router.use(auth, requireRole('student', 'advisor'));

router.get('/', controller.list);
router.get('/unread-count', controller.unreadCount);
router.post('/', validate(openSchema), controller.open);
router.get('/:id/messages', validate(idParamsSchema, 'params'), validate(messagesQuerySchema, 'query'), controller.messages);
router.post('/:id/read', validate(idParamsSchema, 'params'), controller.markRead);
router.post('/:id/messages', validate(idParamsSchema, 'params'), validate(messageSchema), controller.send);
router.patch('/:id/messages/:messageId', validate(messageParamsSchema, 'params'), validate(messageSchema), controller.edit);
router.delete('/:id/messages/:messageId', validate(messageParamsSchema, 'params'), controller.remove);

export default router;
