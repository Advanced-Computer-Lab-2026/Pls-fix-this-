import User from '../../users/user.model.js';
import { getStudentList, getStudentDetails } from '../services/studentList.service.js';
import { buildSearchFilter } from '../services/studentSearch.service.js';
import {
  parseStudentFilters,
  STUDENT_TYPE_VALUES, STANDING_VALUES, ACCOUNT_STATUS_VALUES, BLOCKING_STEP_VALUES,
} from '../services/studentFilter.service.js';
import { NORMAL_STATUS, ADVISING_STATUS } from '../constants/workflowStatus.js';

// Errors that carry a statusCode (400, 404) become a clean JSON response; anything else goes to the error handler.
function sendError(err, res, next) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ success: false, message: err.message });
  }
  return next(err);
}

// GET /api/students?page=1&limit=20&search=ahmed&studentType=advising&major=CS&workflowStatus=Draft
export const getStudents = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

    const { dbFilter, derivedFilter } = parseStudentFilters(req.query);

    // Search (req 7) and filters (req 8) are combined with AND
    const parts = [buildSearchFilter(req.query.search), dbFilter].filter((p) => Object.keys(p).length);
    const filter = parts.length ? { $and: parts } : {};

    const { rows, pagination } = await getStudentList({ page, limit, filter, derivedFilter });

    if (pagination.total === 0) {
      return res.status(200).json({ success: true, message: 'No students found', data: [], pagination });
    }

    res.status(200).json({ success: true, data: rows, pagination });
  } catch (err) {
    sendError(err, res, next);
  }
};

// GET /api/students/:id  (req 9: open a student's details)
export const getStudentById = async (req, res, next) => {
  try {
    const student = await getStudentDetails(req.params.id);
    res.status(200).json({ success: true, data: student });
  } catch (err) {
    sendError(err, res, next);
  }
};

// GET /api/students/filter-options  (values for the frontend dropdowns)
export const getFilterOptions = async (req, res, next) => {
  try {
    const [majors, semesters, advisors] = await Promise.all([
      User.distinct('major', { role: 'student' }),
      User.distinct('currentSemester', { role: 'student' }),
      User.find({ role: 'advisor', isActive: true, inAdvisingSystem: true }).select('fullName gucEmail').sort({ fullName: 1 }).lean(),
    ]);

    res.status(200).json({
      success: true,
      data: {
        studentTypes: STUDENT_TYPE_VALUES,
        advisors: advisors.map((a) => ({ id: a._id, fullName: a.fullName, gucEmail: a.gucEmail })),
        majors: majors.filter(Boolean).sort(),
        semesters: semesters.filter((s) => s != null).sort((a, b) => a - b),
        academicStandings: STANDING_VALUES,
        accountStatuses: ACCOUNT_STATUS_VALUES,
        workflowStatuses: {
          normal: Object.values(NORMAL_STATUS),
          advising: Object.values(ADVISING_STATUS),
        },
        blockingSteps: BLOCKING_STEP_VALUES,
      },
    });
  } catch (err) {
    next(err);
  }
};