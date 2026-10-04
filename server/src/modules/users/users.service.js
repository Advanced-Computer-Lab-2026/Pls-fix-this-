// Service: all business logic; the only file that uses the model
import User from './user.model.js';

export { ADVISING_REASONS } from './user.model.js';

const ADVISOR_FIELDS = 'fullName gucEmail';

export function findUserById(id) {
  return User.findById(id).lean();
}

// Students matching a filter, sorted by student ID, with their advisor's name and email
export function findStudents(filter = {}) {
  return User.find({ ...filter, role: 'student' })
    .sort({ studentId: 1 })
    .populate('advisorId', ADVISOR_FIELDS)
    .lean();
}

// One student with their advisor's name and email, or null
export function findStudentById(id) {
  return User.findOne({ _id: id, role: 'student' }).populate('advisorId', ADVISOR_FIELDS).lean();
}
