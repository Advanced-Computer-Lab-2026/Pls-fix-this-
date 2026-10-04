import User from '../../users/user.model.js';
import { loadWorkflowContext } from './workflowContext.service.js';
import { calculateWorkflowStatus, calculateLastUpdate } from './workflowStatus.service.js';

export async function getStudentList({ page = 1, limit = 20, filter = {} } = {}) {
  const skip = (page - 1) * limit;
  const query = { ...filter, role: 'student' }; // only students, never staff

  const [students, total] = await Promise.all([
    User.find(query)
      .populate('assignedAdvisor', 'fullName gucEmail')
      .sort({ fullName: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(query),
  ]);

  const contextByStudent = await loadWorkflowContext(students.map((s) => s._id));

  const rows = students.map((student) => {
    const ctx = contextByStudent.get(String(student._id));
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
      assignedAdvisor: advisor
        ? { id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail }
        : null,
      workflowStatus: status,
      blockingStep,
      lastUpdate: calculateLastUpdate(student, ctx),
    };
  });

  return {
    rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}