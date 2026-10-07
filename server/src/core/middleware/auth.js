// Requires a valid access token (Authorization: Bearer <token>) and sets
// req.user = { id, name, email, role } for the account it belongs to
import { authenticate } from '../../modules/auth/auth.service.js';

// Re-exported so routes can import auth and requireRole from one file
export { requireRole } from './requireRole.js';

export async function auth(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  req.user = await authenticate(token);
  next();
}
