// TEMPORARY: replaces Team 1's auth middleware while testing. Delete once login is ready.
// Pick the role per request with the header:  x-mock-role: Coordinator

export const authenticate = (req, res, next) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(500).json({ success: false, message: 'Mock auth must not run in production' });
  }
  req.user = {
    id: 'mock-user-id',
    name: 'Mock User',
    email: 'mock@guc.edu.eg',
   role: req.header('x-mock-role') || 'coordinator',
    isActive: true,
  };
  next();
};
