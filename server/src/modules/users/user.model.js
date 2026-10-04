// Model: one account per person (student, advisor, coordinator or administrator)
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { integer } from '../../core/utils/schemaHelpers.js';

const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];
export const ADVISING_REASONS = [
  'probation',
  'failed_courses',
  'unattended_courses',
  'undeclared_major',
  'transfer',
];
const STUDENT_FIELDS = [
  'studentId',
  'studentType',
  'faculty',
  'major',
  'currentSemester',
  'gpa',
  'academicStanding',
  'advisorId',
  'advisorHistory',
  'advisingReasons',
];
const STUDENT_EMAIL = /^[^\s@]+@student\.guc\.edu\.eg$/;
const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;
const BCRYPT_COST = 10;

function isStudent() {
  return this.role === 'student';
}

// One entry per advisor assignment; `to` stays null while the assignment is current
const advisorHistorySchema = new mongoose.Schema(
  {
    advisorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    from: { type: Date, required: true },
    to: { type: Date, default: null },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    gucEmail: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    // Student-only fields: required for students, absent for staff
    studentId: { type: String, unique: true, sparse: true, trim: true, required: isStudent },
    studentType: { type: String, enum: ['normal', 'advising'], required: isStudent },
    faculty: { type: String, trim: true, required: isStudent },
    major: { type: String, trim: true, required: isStudent },
    currentSemester: integer({ min: 1, required: isStudent }),
    // German scale: 0.7 is the best grade, 5.0 the worst
    gpa: { type: Number, min: 0.7, max: 5.0 },
    academicStanding: {
      type: String,
      enum: ['good_standing', 'probation'],
      required: isStudent,
    },
    // Current advisor; only advising students have one
    advisorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    advisorHistory: { type: [advisorHistorySchema], default: undefined },
    advisingReasons: { type: [{ type: String, enum: ADVISING_REASONS }], default: undefined },
    // Always a bcrypt hash; load it explicitly with .select('+password')
    password: { type: String, required: true, select: false },
    // Deactivation sets this to false; users are never deleted so their history stays
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.password;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ role: 1, isActive: 1 });

userSchema.pre('validate', function () {
  if (!ROLES.includes(this.role)) return;
  const student = this.role === 'student';
  if (this.gucEmail && !(student ? STUDENT_EMAIL : STAFF_EMAIL).test(this.gucEmail)) {
    const domain = student ? '@student.guc.edu.eg' : '@guc.edu.eg';
    this.invalidate('gucEmail', `A ${this.role} email must end with ${domain}`);
  }
  if (!student) {
    for (const field of STUDENT_FIELDS) {
      if (this[field] == null || this[field] === '') {
        // Left unset (not null) so the sparse studentId index skips staff
        this[field] = undefined;
      } else {
        this.invalidate(field, `${field} is only allowed for students`);
      }
    }
  }
});

// Only runs on save() and create(); insertMany and update queries bypass it
userSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_COST);
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export default mongoose.model('User', userSchema);
