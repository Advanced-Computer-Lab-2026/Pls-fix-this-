// Model: Mongoose schema and model
// Link table: which instructors teach which offering (an offering can have several)
import mongoose from 'mongoose';

const offeringInstructorSchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    instructor: { type: mongoose.Schema.Types.ObjectId, ref: 'Instructor', required: true },
  },
  { timestamps: true }
);

// The same instructor is linked to an offering only once
offeringInstructorSchema.index({ offering: 1, instructor: 1 }, { unique: true });

export default mongoose.model('OfferingInstructor', offeringInstructorSchema);
