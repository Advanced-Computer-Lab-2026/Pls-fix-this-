// Req 6 is only for Coordinator / Administrator.
// Relies on Team 1's auth middleware having set req.user = { id, name, email, role }.

const ALLOWED_ROLES = ['coordinator', 'administrator'];
export default function requireStaffRole(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }
  if (!ALLOWED_ROLES.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Access denied' });
  }
  next();
}
