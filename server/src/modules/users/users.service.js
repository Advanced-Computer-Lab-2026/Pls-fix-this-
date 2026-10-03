// Service: all business logic; the only file that uses the model
import User from './user.model.js';

export function findUserById(id) {
  return User.findById(id).lean();
}

// Students matching a filter, sorted by student ID, with their advisor's name and email
export function findStudents(filter = {}) {
  return User.find({ ...filter, role: 'student' })
    .sort({ studentId: 1 })
    .populate('advisorId', 'fullName gucEmail')
    .lean();
}
