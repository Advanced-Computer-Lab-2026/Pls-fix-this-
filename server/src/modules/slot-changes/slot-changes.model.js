// Model: an advising student's request to change one lecture, tutorial or lab slot (reqs 40-42).
// Advisors and Coordinators answer it in Team 3's reqs 43-48 (approvedSlotId, respondedBy, responseNote).
import mongoose from 'mongoose';
import { SLOT_CHANGE_STATUSES, COMPONENT_TYPES, MAX_NOTE_LENGTH } from './slot-changes.rules.js';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const slotChangeRequestSchema = new Schema(
  {
    // the requester; Team 2's workflow status finds requests by this field name
    student:        { type: ObjectId, ref: 'User', required: true },
    scheduleId:     { type: ObjectId, ref: 'Schedule', required: true },
    termId:         { type: ObjectId, ref: 'AcademicTerm', required: true },

    // what the request is about, taken from the slot (never typed in by the student)
    courseId:       { type: ObjectId, ref: 'Course', required: true },
    componentType:  { type: String, enum: COMPONENT_TYPES, required: true },
    currentSlotId:  { type: ObjectId, ref: 'Slot', required: true },
    preferenceNote: { type: String, trim: true, maxlength: MAX_NOTE_LENGTH }, // e.g. "I prefer Tuesday"

    status:         { type: String, enum: SLOT_CHANGE_STATUSES, default: 'Pending' },

    // the answer (Team 3, req 48)
    approvedSlotId: { type: ObjectId, ref: 'Slot' }, // the replacement slot, when approved
    respondedBy:    { type: ObjectId, ref: 'User' },
    respondedAt:    { type: Date },
    responseNote:   { type: String, trim: true },

    withdrawnAt:    { type: Date }, // req 42
  },
  { timestamps: true }
);

// One pending request per slot per student; answered or withdrawn ones are kept as history
slotChangeRequestSchema.index(
  { student: 1, currentSlotId: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);
// req 81: pending requests of a schedule; req 41: a student's requests
slotChangeRequestSchema.index({ scheduleId: 1, status: 1 });
// Team 3's lists (reqs 43-46): filter by status, newest first
slotChangeRequestSchema.index({ status: 1, createdAt: -1 });

export const SlotChangeRequest =
  mongoose.models.SlotChangeRequest
  || mongoose.model('SlotChangeRequest', slotChangeRequestSchema, 'slotChangeRequests');
