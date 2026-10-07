// Model: Mongoose schema and model
// A slot: one weekly class meeting of an offering ("CSEN 401 Tutorial 7, Sun 10:15-11:45, C7.203")
// One collection for lectures, tutorials and labs; the type field tells them apart.
// remainingCapacity is not stored: the service computes maxCapacity - assignedCount.
import mongoose from 'mongoose';
import { SLOT_TYPES, DAYS } from './courseOfferings.rules.js';
import { TIME_PATTERN } from '../../core/utils/time.js';

const slotSchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    // Copied from the offering so "all slots in this term" is one query (used by clash checks)
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },

    type: { type: String, enum: SLOT_TYPES, required: true },
    groupNumber: { type: Number, min: 1, required: true }, // Lecture 1, Tutorial 7, Lab 7

    day: { type: String, enum: DAYS, required: true },
    startTime: { type: String, match: TIME_PATTERN, required: true }, // "08:30"
    endTime: { type: String, match: TIME_PATTERN, required: true },
    room: { type: String, required: true, trim: true, uppercase: true }, // "C7.203", "H14"

    // Optional: the lecturer or TA for this group; must be one of the offering's instructors
    instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'Instructor' },

    maxCapacity: { type: Number, min: 0, required: true },
    // Never set by the admin form: only the system changes it when students are assigned (Team 4)
    assignedCount: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

// Each group number is used once per type within an offering
slotSchema.index({ offering: 1, type: 1, groupNumber: 1 }, { unique: true });
// Fast lookup of a term's slots on a given day, for clash checks
slotSchema.index({ term: 1, day: 1 });

export default mongoose.model('Slot', slotSchema);
