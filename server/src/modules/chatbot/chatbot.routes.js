// Routes: the students' help assistant, mounted at /api/chatbot
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { rateLimit } from '../../core/middleware/rateLimit.js';
import { sendMessage, getConversation, resetConversation } from './chatbot.controller.js';
import { sendMessageSchema } from './chatbot.validation.js';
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
// The widget's earlier messages, when it opens (no input)
router.get('/conversation', getConversation);
// "Start over": forget the conversation (no input)
router.delete('/conversation', resetConversation);

export default router;
