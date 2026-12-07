// Model: one study-room booking: a room, a day and a GUC period, for a group of students.
// The organizer booked it; members lists everyone in the group, the organizer included.
import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL } from '../../core/utils/schemaHelpers.js';
import { TIME_PATTERN } from '../../core/utils/time.js';
import { ROOM_CODE_PATTERN } from './room-bookings.rules.js';

const { ObjectId } = mongoose.Schema.Types;
export const BOOKING_STATUSES = ['Booked', 'Cancelled'];

const roomBookingSchema = new mongoose.Schema(
  {
    room: { type: String, required: true, uppercase: true, match: ROOM_CODE_PATTERN },
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // Cairo calendar day
    period: { type: Number, min: 1, required: true },
    startTime: { type: String, match: TIME_PATTERN, required: true },
    endTime: { type: String, match: TIME_PATTERN, required: true },
    // The instant the period starts, for "has it started?" and the reminder
    startsAt: { type: Date, required: true },

    organizer: { type: ObjectId, ref: USER_MODEL, required: true },
    members: { type: [{ type: ObjectId, ref: USER_MODEL }], required: true },

    status: { type: String, enum: BOOKING_STATUSES, default: 'Booked' },
    cancelledAt: Date,
    cancelledBy: { type: ObjectId, ref: USER_MODEL }, // empty when the system cancelled it
    cancelReason: String,
    reminderSentAt: Date,
  },
  { timestamps: true }
);

const active = { partialFilterExpression: { status: 'Booked' } };
// One active booking per room and period: two students clicking at once cannot both get it
roomBookingSchema.index({ room: 1, date: 1, period: 1 }, { unique: true, ...active });
// A student is in at most one active booking per period (one entry per member: a multikey index)
roomBookingSchema.index({ members: 1, date: 1, period: 1 }, { unique: true, ...active });
roomBookingSchema.index({ status: 1, startsAt: 1 });

export default mongoose.model('RoomBooking', roomBookingSchema);
