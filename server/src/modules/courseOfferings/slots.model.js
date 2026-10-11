// Model: Mongoose schema and model
// A slot: one weekly class meeting of an offering ("CSEN 401 Tutorial 7, Sun 10:15-11:45, C7.203")
// One collection for lectures, tutorials and labs; the type field tells them apart.
// A group can meet several times a week (MATH 103 Lecture 1: Sat and Mon), one slot per meeting.
// remainingCapacity is not stored: the service computes maxCapacity - assignedCount.
import mongoose from 'mongoose';
import { SLOT_TYPES, DAYS } from './courseOfferings.rules.js';
import { TIME_PATTERN } from '../../core/utils/time.js';
import { MAJORS } from '../courses/courses.rules.js';

const slotSchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    // Copied from the offering so "all slots in this term" is one query (used by clash checks)
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'AcademicTerm', required: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },

    type: { type: String, enum: SLOT_TYPES, required: true },
    groupNumber: { type: Number, min: 1, required: true }, // Lecture 1, Tutorial 7, Lab 7
    // Tutorials and labs only: the groupNumber of the lecture group they belong to
    // (Tutorial 7 with lectureGroup 1 belongs to Lecture 1). Empty for lectures.
    lectureGroup: { type: Number, min: 1 },
    // Tutorials and labs only: the major whose students attend this section, when the offering is
    // open to several majors (CSEN and DMET share its lectures, not its sections). Lectures never
    // have one. Slots saved before this field existed have none: any of the offering's majors.
    major: { type: String, enum: MAJORS },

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

// The same meeting (group + day + start time) can't be stored twice in an offering;
// a group may still have several meetings on different days/times
slotSchema.index({ offering: 1, type: 1, groupNumber: 1, day: 1, startTime: 1 }, { unique: true });
// Fast lookup of a term's slots on a given day, for clash checks
slotSchema.index({ term: 1, day: 1 });

export default mongoose.model('Slot', slotSchema);
