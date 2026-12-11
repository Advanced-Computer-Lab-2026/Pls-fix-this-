// Model: one room of buildings C and D that students may book ("C7.203": part C7, floor 2, room 3).
// Filled by seed/rooms.seed.js; an administrator marks staff rooms, which are never bookable.
import mongoose from 'mongoose';
import { BUILDINGS, PARTS, FLOORS, ROOMS_PER_FLOOR, ROOM_CODE_PATTERN } from './room-bookings.rules.js';

const roomSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, uppercase: true, match: ROOM_CODE_PATTERN },
    building: { type: String, enum: Object.keys(BUILDINGS), required: true },
    part: { type: String, enum: PARTS, required: true },
    floor: { type: Number, min: 1, max: FLOORS, required: true },
    number: { type: Number, min: 1, max: ROOMS_PER_FLOOR, required: true },
    isStaffRoom: { type: Boolean, default: false },
  },
  { timestamps: true }
);

roomSchema.index({ building: 1, part: 1, floor: 1, number: 1 });

export default mongoose.model('Room', roomSchema);
