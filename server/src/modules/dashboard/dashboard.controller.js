// Controller: reads the request, calls the service, sends the response
import * as service from './dashboard.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/dashboard?studentType=advising&requestType=extra_hours&advisor=<id>&page=1  (req 122)
export const getDashboard = asyncHandler(async (req, res) => {
  const { students, pagination, ...groups } = await service.getDashboard(req.query);
  res.json({ success: true, data: { ...groups, students }, pagination });
});
