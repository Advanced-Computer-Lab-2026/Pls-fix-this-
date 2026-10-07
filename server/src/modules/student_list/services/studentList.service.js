import User from '../../users/user.model.js';
import { loadWorkflowContext } from './workflowContext.service.js';
import { calculateWorkflowStatus, calculateLastUpdate } from './workflowStatus.service.js';

function toRow(student, ctx) {
  const { status, blockingStep } = calculateWorkflowStatus(student, ctx);
  const advisor = student.assignedAdvisor;

  return {
    id: student._id,
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    studentId: student.studentId,
    studentType: student.studentType,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    accountStatus: student.isActive ? 'active' : 'inactive',
    assignedAdvisor: advisor
      ? { id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail }
      : null,
    workflowStatus: status,
    blockingStep,
    lastUpdate: calculateLastUpdate(student, ctx),
  };
}

export async function getStudentList({ page = 1, limit = 20, filter = {}, derivedFilter = {} } = {}) {
  const skip = (page - 1) * limit;
  const query = { ...filter, role: 'student' }; // only students, never staff
  const needsDerived = Boolean(derivedFilter.workflowStatus || derivedFilter.blockingStep);

  const baseFind = () =>
    User.find(query).populate('assignedAdvisor', 'fullName gucEmail').sort({ fullName: 1 });

  // Normal path: MongoDB does the paging.
  if (!needsDerived) {
    const [students, total] = await Promise.all([
      baseFind().skip(skip).limit(limit).lean(),
      User.countDocuments(query),
    ]);
    const contextByStudent = await loadWorkflowContext(students.map((s) => s._id));
    const rows = students.map((s) => toRow(s, contextByStudent.get(String(s._id))));

    return { rows, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  // Derived path: status is calculated, so calculate for all matches, filter, then page.
  const students = await baseFind().lean();
  const contextByStudent = await loadWorkflowContext(students.map((s) => s._id));

  const matching = students
    .map((s) => toRow(s, contextByStudent.get(String(s._id))))
    .filter((row) =>
      (!derivedFilter.workflowStatus || row.workflowStatus === derivedFilter.workflowStatus) &&
      (!derivedFilter.blockingStep || row.blockingStep === derivedFilter.blockingStep));

  const total = matching.length;
  return {
    rows: matching.slice(skip, skip + limit),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };




  
}


function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function getStudentDetails(id) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw httpError(400, 'Invalid student id');

  const student = await User.findOne({ _id: id, role: 'student' }) // never returns staff
    .populate('assignedAdvisor', 'fullName gucEmail')
    .lean();
  if (!student) throw httpError(404, 'Student not found');

  const contextByStudent = await loadWorkflowContext([student._id]);
  const ctx = contextByStudent.get(String(student._id));

  return {
    ...toRow(student, ctx),
    createdAt: student.createdAt,
    updatedAt: student.updatedAt,
  };
}