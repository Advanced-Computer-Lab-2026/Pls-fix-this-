// Schema building blocks shared by several modules' models
import mongoose from 'mongoose';

// Models owned by other modules; change these if those teams name them differently
export const USER_MODEL = 'User';
export const COURSE_MODEL = 'Course';
export const ACADEMIC_TERM_MODEL = 'AcademicTerm';
export const EXTRA_HOURS_REQUEST_MODEL = 'ExtraHoursRequest';
export const EXIT_EXAM_REQUEST_MODEL = 'ExitExamRequest';

export const integer = (options = {}) => ({
  type: Number,
  validate: { validator: Number.isInteger, message: '{PATH} must be an integer' },
  ...options,
});

// Money is stored as an integer number of piasters (1 EGP = 100 piasters)
export const piasters = integer;

// Who performed an action, copied at that moment so history survives renames
export const actorSnapshotSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: USER_MODEL },
    name: String,
    email: String,
    role: String,
  },
  { _id: false }
);
