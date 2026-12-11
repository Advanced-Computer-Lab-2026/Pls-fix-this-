import mongoose from 'mongoose';
import { USER_MODEL, ACADEMIC_TERM_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const personalDeadlineSchema = new mongoose.Schema({
  student: { type: ObjectId, ref: USER_MODEL, required: true, index: true },
  term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  category: { type: String, enum: ['Quiz', 'Project', 'Presentation', 'Study', 'Other'], required: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['Pending', 'Active', 'Completed'], default: 'Pending', index: true },
}, { timestamps: true });

personalDeadlineSchema.index({ student: 1, term: 1, date: 1 });
export default mongoose.model('PersonalDeadline', personalDeadlineSchema);
