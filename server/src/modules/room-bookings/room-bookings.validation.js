// Validation: the shape of room-booking input (no database)
import Joi from 'joi';
import { isCalendarDate } from '../../core/utils/cairoDate.js';
import { BUILDINGS, PARTS, FLOORS, MAX_GROUP_SIZE } from './room-bookings.rules.js';

const fields = {
  date: Joi.string()
    .trim()
    .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid')))
    .messages({ 'any.invalid': '{#label} must be a date in the YYYY-MM-DD format' }),
  period: Joi.number().integer().min(1).max(5),
  room: Joi.string().trim().uppercase().pattern(/^[CD]\d\.\d{3}$/).messages({
    'string.pattern.base': 'room must be a room code such as C7.203',
  }),
  building: Joi.string().valid(...Object.keys(BUILDINGS)),
  part: Joi.string().uppercase().valid(...PARTS),
  floor: Joi.number().integer().min(1).max(FLOORS),
};

// GET /availability?date=2026-12-13&period=2&building=C&part=C7&floor=2
export const availabilityQuerySchema = Joi.object({
  date: fields.date.required(),
  period: fields.period.required(),
  building: fields.building,
  part: fields.part,
  floor: fields.floor,
});

// POST / { date, period, room, memberIds: ['58-1001', ...] } (classmates; the organizer is the logged-in student)
export const createSchema = Joi.object({
  date: fields.date.required(),
  period: fields.period.required(),
  room: fields.room.required(),
  memberIds: Joi.array()
    .items(Joi.string().trim().pattern(/^\d{2}-\d{3,5}$/).messages({ 'string.pattern.base': 'each member ID must look like 58-1001' }))
    .unique()
    .max(MAX_GROUP_SIZE - 1)
    .default([])
    .messages({ 'array.unique': 'a student ID is listed twice', 'array.max': `a group can have at most ${MAX_GROUP_SIZE} students` }),
});

// GET /mine?scope=upcoming|past
export const mineQuerySchema = Joi.object({
  scope: Joi.string().valid('upcoming', 'past').default('upcoming'),
});

// PATCH /:id/cancel { reason? } (the reason is used for an administrator's cancellation)
export const cancelSchema = Joi.object({
  reason: Joi.string().trim().max(200).allow(''),
});

// GET / (administrator) ?from=&to=&status= (a range of days; by default today and the next 6),
// or ?scope=past&page=&limit= (every past booking, newest first)
export const listQuerySchema = Joi.object({
  scope: Joi.string().valid('past'),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  from: fields.date,
  to: fields.date,
  status: Joi.string().valid('Booked', 'Cancelled'),
});

// GET /rooms (administrator)
export const roomsQuerySchema = Joi.object({
  building: fields.building,
  part: fields.part,
  floor: fields.floor,
  isStaffRoom: Joi.boolean(),
});

// PATCH /rooms/:code { isStaffRoom }
export const staffRoomSchema = Joi.object({
  isStaffRoom: Joi.boolean().required(),
});

export const idParamSchema = Joi.object({
  id: Joi.string().hex().length(24).required().messages({ 'string.length': 'id must be a valid id', 'string.hex': 'id must be a valid id' }),
});

export const codeParamSchema = Joi.object({
  code: fields.room.required(),
});
