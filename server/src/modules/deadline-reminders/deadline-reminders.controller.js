// Controller: reads the request, calls the service, sends the response
import * as service from './deadline-reminders.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/deadline-reminders?page=1&limit=20
export const listReminders = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listReminders(req.query);
  res.json({ success: true, data: rows, pagination });
});

// POST /api/deadline-reminders/run  (req 121: run the reminder check now)
export const runNow = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.runDeadlineReminders() });
});
