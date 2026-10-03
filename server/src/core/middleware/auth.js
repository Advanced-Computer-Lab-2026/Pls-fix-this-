// Placeholder auth: lets every request through until the real auth module exists.
// Routes already use these, so swapping in the real versions needs no route changes.

export const auth = (req, res, next) => {
  // TODO(auth): verify token, block deactivated accounts, set req.user
  next();
};

export const requireRole = (...roles) => (req, res, next) => {
  // TODO(auth): return 403 unless req.user.role is in roles
  next();
};
