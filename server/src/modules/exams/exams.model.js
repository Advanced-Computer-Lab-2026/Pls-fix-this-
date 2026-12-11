// Model: one exam of a course in a term: its midterm, its final or its make-up final. Every major
// and group that takes the course sits it together, so a course has at most one exam of each kind.
import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL, COURSE_MODEL } from '../../core/utils/schemaHelpers.js';
import { TIME_PATTERN } from '../../core/utils/time.js';
import { EXAM_KINDS } from './exams.rules.js';

const { ObjectId } = mongoose.Schema.Types;

const examSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    kind: { type: String, enum: EXAM_KINDS, required: true },
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // Cairo calendar day
    startTime: { type: String, required: true, match: TIME_PATTERN },
    durationMinutes: { type: Number, required: true, min: 30, max: 360 },
    createdBy: { type: ObjectId, ref: USER_MODEL },
  },
  { timestamps: true }
);

examSchema.index({ term: 1, kind: 1, course: 1 }, { unique: true });
examSchema.index({ term: 1, kind: 1, date: 1 });

export default mongoose.model('Exam', examSchema);
