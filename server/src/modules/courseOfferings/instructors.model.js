// Model: Mongoose schema and model
// An instructor (lecturer or TA). Not a system user, so no login.
// Filled by seed/createInstructors.js. Read-only over the API: GET /api/course-offerings/instructors.
import mongoose from 'mongoose';

const instructorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // GUC staff email; unique, so the same person is never stored twice
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: /^[^\s@]+@guc\.edu\.eg$/,
    },
  },
  { timestamps: true }
);

export default mongoose.model('Instructor', instructorSchema);
