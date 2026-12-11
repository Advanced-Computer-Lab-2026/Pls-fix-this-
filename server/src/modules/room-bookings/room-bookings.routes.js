// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './room-bookings.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  availabilityQuerySchema, createSchema, mineQuerySchema, cancelSchema, listQuerySchema,
  roomsQuerySchema, staffRoomSchema, idParamSchema, codeParamSchema,
} from './room-bookings.validation.js';

const router = Router();
const student = [auth, requireRole('student')];
const admin = [auth, requireRole('administrator')];

// Students: find an empty room and book it for themselves or a group
router.get('/options', ...student, controller.getOptions);
router.get('/availability', ...student, validate(availabilityQuerySchema, 'query'), controller.getAvailability);
router.get('/mine', ...student, validate(mineQuerySchema, 'query'), controller.listMyBookings);
router.post('/', ...student, validate(createSchema), controller.createBooking);
router.patch('/:id/leave', ...student, validate(idParamSchema, 'params'), controller.leaveBooking);

// The organizer, or an administrator, cancels a booking
router.patch('/:id/cancel', auth, requireRole('student', 'administrator'), validate(idParamSchema, 'params'), validate(cancelSchema), controller.cancelBooking);

// Administrators: the day's bookings, the rooms, and staff rooms
router.get('/', ...admin, validate(listQuerySchema, 'query'), controller.listBookings);
router.get('/rooms', ...admin, validate(roomsQuerySchema, 'query'), controller.listRooms);
router.patch('/rooms/:code', ...admin, validate(codeParamSchema, 'params'), validate(staffRoomSchema), controller.setStaffRoom);
router.post('/run-job', ...admin, controller.runJob);

export default router;
