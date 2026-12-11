// Controller: reads the request, calls the service, sends the response
import * as service from './room-bookings.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/room-bookings/options
export const getOptions = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getOptions() });
});

// GET /api/room-bookings/availability?date=&period=&building=&part=&floor=
export const getAvailability = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getAvailability(req.user, req.query) });
});

// POST /api/room-bookings
export const createBooking = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await service.createBooking(req.user, req.body) });
});

// GET /api/room-bookings/mine?scope=upcoming|past
export const listMyBookings = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listMyBookings(req.user, req.query) });
});

// PATCH /api/room-bookings/:id/cancel
export const cancelBooking = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.cancelBooking(req.user, req.params.id, req.body) });
});

// PATCH /api/room-bookings/:id/leave
export const leaveBooking = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.leaveBooking(req.user, req.params.id) });
});

// GET /api/room-bookings?from=&to=&status=  or  ?scope=past&page=&limit=  (administrator)
export const listBookings = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listBookings(req.query);
  res.json({ success: true, data: rows, ...(pagination && { pagination }) });
});

// GET /api/room-bookings/rooms  (administrator)
export const listRooms = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listRooms(req.query) });
});

// PATCH /api/room-bookings/rooms/:code  (administrator)
export const setStaffRoom = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.setStaffRoom(req.params.code, req.body.isStaffRoom) });
});

// POST /api/room-bookings/run-job  (administrator: send due reminders and cancel clashes now)
export const runJob = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.runRoomBookingJob() });
});
