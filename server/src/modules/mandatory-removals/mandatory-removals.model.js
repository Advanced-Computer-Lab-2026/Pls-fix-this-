// Model: one request by an Advisor to remove a course from an advising student's mandatory list
// (req 64), listed and opened by the Coordinator (reqs 65-68) and decided by them (req 69).
import mongoose from 'mongoose';
import { integer, actorSnapshotSchema, USER_MODEL, COURSE_MODEL } from '../../core/utils/schemaHelpers.js';
import { REMOVAL_REASONS, REMOVAL_STATUSES, DETAILS_MAX_LENGTH } from './mandatory-removals.rules.js';

const { ObjectId } = mongoose.Schema.Types;

const mandatoryRemovalRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    // Copy of the university ID (e.g. 58-1001), so the Coordinator's search is one query
    studentId: { type: String, required: true, trim: true },

    // The course, copied at submission so the request still reads correctly if the catalogue changes
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    courseCode: { type: String, required: true, trim: true },
    courseName: { type: String, required: true, trim: true },
    creditHours: integer({ required: true, min: 0 }),

    reason: { type: String, enum: REMOVAL_REASONS, required: true },
    // Only for restricted_pair: the course that cannot be taken in the same term
    pairedCourseCode: { type: String, trim: true },
    details: { type: String, default: '', trim: true, maxlength: DETAILS_MAX_LENGTH }, // any length, even none

    // The Advisor, copied so the search by name or email is one query and survives renames
    requestedBy: { type: actorSnapshotSchema, required: true },

    status: { type: String, enum: REMOVAL_STATUSES, default: 'Pending' },
    // Set by the Coordinator's decision (req 69)
    responseNote: { type: String, trim: true },
    decidedBy: actorSnapshotSchema,
    decidedAt: Date,
  },
  // createdAt is the submission date the Coordinator filters by
  { timestamps: true }
);

mandatoryRemovalRequestSchema.index({ createdAt: -1 });
mandatoryRemovalRequestSchema.index({ status: 1, createdAt: -1 });
mandatoryRemovalRequestSchema.index({ 'requestedBy.userId': 1 });
mandatoryRemovalRequestSchema.index({ student: 1, createdAt: -1 });
// At most one pending request per student and course, even if two arrive at the same moment
mandatoryRemovalRequestSchema.index(
  { student: 1, courseCode: 1 },
  { unique: true, partialFilterExpression: { status: 'Pending' } }
);

export default mongoose.model('MandatoryRemovalRequest', mandatoryRemovalRequestSchema);
