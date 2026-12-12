// Routes: the students' help assistant, mounted at /api/chatbot
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { rateLimit } from '../../core/middleware/rateLimit.js';
import { sendMessage, streamMessage, getChat, deleteChat, confirmAction, dismissAction } from './chatbot.controller.js';
import { actionParamsSchema, chatParamsSchema, confirmActionSchema, sendMessageSchema } from './chatbot.validation.js';
import { MESSAGES_PER_MINUTE } from './chatbot.rules.js';

const router = Router();

// Students only: the assistant reads the signed-in student's own data
router.use(auth, requireRole('student'));

// Every question costs a model call, so each student may ask a few per minute (counted per account,
// so students behind the same campus network don't share a limit)
const questionsPerStudent = rateLimit({
  windowSeconds: 60,
  limit: MESSAGES_PER_MINUTE,
  key: (req) => req.user.id,
  message: 'You are sending messages too quickly. Please wait a minute and try again.',
});

router.post('/messages', questionsPerStudent, validate(sendMessageSchema), sendMessage);
// The same question, answered as NDJSON: a line per step (searching, thinking, a tool) while the
// assistant works, then the answer. The widget uses this one to show what the assistant is doing.
router.post('/messages/stream', questionsPerStudent, validate(sendMessageSchema), streamMessage);
// The chat's earlier messages, when the widget opens in a tab that already has a chat
router.get('/chats/:chatId', validate(chatParamsSchema, 'params'), getChat);
// "New chat": forget the tab's current chat
router.delete('/chats/:chatId', validate(chatParamsSchema, 'params'), deleteChat);
// A card's button, after the student confirmed: book the proposed room or send the drafted message
// (once). The assistant itself never calls these: only the student's click does
router.post('/actions/:actionId/confirm', validate(actionParamsSchema, 'params'), validate(confirmActionSchema), confirmAction);
// "Not now" / "Discard": the proposal can't be confirmed any more
router.post('/actions/:actionId/dismiss', validate(actionParamsSchema, 'params'), dismissAction);

export default router;
