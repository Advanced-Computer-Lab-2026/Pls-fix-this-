// Model: one account per person (student, advisor, coordinator or administrator)
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { integer } from '../../core/utils/schemaHelpers.js';

export const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];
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
// The university ID, e.g. 58-1001 or 64-12345: the format Team 5's routes accept
const STUDENT_ID = /^\d{2}-\d{4,5}$/;
const BCRYPT_COST = 10;
// bcrypt ignores everything after the 72nd byte of a password
const BCRYPT_MAX_BYTES = 72;

function isStudent() {
  return this.role === 'student';
}

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    gucEmail: { type: String, required: true, unique: true, lowercase: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    // Student-only fields: required for students, absent for staff
    
    studentId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      required: isStudent,
      // Students only: staff are refused any studentId by pre('validate') below
      validate: {
        validator(value) {
          return this.role !== 'student' || STUDENT_ID.test(value);
        },
        message: 'studentId must use the XX-XXXX format, for example 58-1001',
      },
    },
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
    // One entry per assignment; `to` is null while the assignment is current
    advisorHistory: {
      type: [
        {
          advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          assignedAt: { type: Date, default: Date.now },
          assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          to: { type: Date, default: null },
          // Sprint 3, sick leave: a temporary cover of another advisor's student until `until`
          temporary: { type: Boolean },
          coverFor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          leave: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisorLeave' },
          until: { type: Date },
          _id: false,
        },
      ],
      default: undefined, // Mongoose arrays default to [], which would fail the staff check in pre('validate')
    },
    advisingReasons: { type: [{ type: String, enum: ADVISING_REASONS }], default: undefined },
    // Always a bcrypt hash; load it explicitly with .select('+password')
    password: {
      type: String,
      required: true,
      select: false,
      // Runs on a password as it is set, before the pre-save hook replaces it with its hash
      validate: {
        validator: (value) => typeof value !== 'string' || Buffer.byteLength(value) <= BCRYPT_MAX_BYTES,
        message: `password must be at most ${BCRYPT_MAX_BYTES} bytes long`,
      },
    },
    // Deactivation sets this to false; users are never deleted so their history stays
    isActive: { type: Boolean, default: true },
    inAdvisingSystem: { type: Boolean},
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
     if (this.role === 'advisor') {
     if (this.inAdvisingSystem == null) this.inAdvisingSystem = false;
   } else if (this.inAdvisingSystem != null) {
     this.invalidate('inAdvisingSystem', 'inAdvisingSystem is only allowed for advisors');
   } else {
     this.inAdvisingSystem = undefined;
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
