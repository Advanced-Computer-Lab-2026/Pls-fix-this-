// Controller: reads the request, calls the service, sends the response
import * as service from './probation-warnings.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/probation-warnings?studentId=58-10&page=1&limit=20
export const listWarnings = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listWarnings(req.query);
  res.json({ success: true, data: rows, pagination });
});

// POST /api/probation-warnings/run  (req 118: run the daily check now)
export const runNow = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.runProbationWarnings() });
});
