// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './auth.controller.js';
import { loginSchema } from './auth.validation.js';
import { validate } from '../../core/middleware/validate.js';
import { auth } from '../../core/middleware/auth.js';

const router = Router();

router.post('/login', validate(loginSchema), controller.login);
// No body on these two: the refresh token is read from its cookie
router.post('/refresh', controller.refresh);
router.post('/logout', controller.logout);
router.get('/me', auth, controller.me);

export default router;
