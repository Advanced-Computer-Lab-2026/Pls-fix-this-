// Model: a published exam schedule (a term's midterms, finals or make-up finals). Until it is
// published the schedule can be changed (and exams swapped); students see it only once published.
import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL } from '../../core/utils/schemaHelpers.js';
import { EXAM_KINDS } from './exams.rules.js';

const { ObjectId } = mongoose.Schema.Types;

const examPeriodSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    kind: { type: String, enum: EXAM_KINDS, required: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: ObjectId, ref: USER_MODEL },
  },
  { timestamps: true }
);

examPeriodSchema.index({ term: 1, kind: 1 }, { unique: true });

export default mongoose.model('ExamPeriod', examPeriodSchema);
