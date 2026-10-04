import { getStudentList } from '../services/studentList.service.js';

// GET /api/students?page=1&limit=20
export const getStudents = async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);

    const { rows, pagination } = await getStudentList({ page, limit });

    res.status(200).json({ success: true, data: rows, pagination });
  } catch (err) {
    next(err);
  }
};
