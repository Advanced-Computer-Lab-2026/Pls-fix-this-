// Model: one advising student's scheduling preferences for one academic term
import mongoose from 'mongoose';
import { integer, USER_MODEL } from '../../core/utils/schemaHelpers.js';
import {
  DAYS,
  SLOTS,
  DAY_TYPES,
  SLOT_TYPES,
  GROUP_TYPES,
  PREFERENCE_TYPES,
  MAX_PREFERENCES,
  MAX_NOTE_LENGTH,
} from './schedule-preferences.rules.js';

const { ObjectId } = mongoose.Schema.Types;

// Owned by Team 3 (academicTerms module)
export const ACADEMIC_TERM_MODEL = 'AcademicTerm';

// Team 3's AcademicTerm model when it is loaded; until their module is merged, a minimal
// stand-in on the same collection so terms can be seeded and preferences tested.
// Call it at request time (after every module has loaded), never at import time.
export function getAcademicTermModel() {
  if (mongoose.models[ACADEMIC_TERM_MODEL]) return mongoose.models[ACADEMIC_TERM_MODEL];
  const standIn = new mongoose.Schema(
    {
      academicYear: { type: String, required: true }, // e.g. "2026/2027"
      season: { type: String, required: true },
      advisingDeadline: { type: Date, required: true },
    },
    { timestamps: true, strict: false } // keeps Team 3's other date fields as-is
  );
  return mongoose.model(ACADEMIC_TERM_MODEL, standIn);
}

function hasType(types) {
  return function () {
    return types.includes(this.type);
  };
}

// One ranked wish; which fields apply depends on `type`
const preferenceSchema = new mongoose.Schema(
  {
    type: { type: String, enum: PREFERENCE_TYPES, required: true },
    // preferDay / avoidDay / dayOff: required; preferSlots / avoidSlots: optional (null = every day)
    day: { type: String, enum: [...DAYS, null], default: undefined, required: hasType(DAY_TYPES) },
    fromSlot: integer({ min: SLOTS[0], max: SLOTS.at(-1), required: hasType(SLOT_TYPES) }),
    toSlot: integer({ min: SLOTS[0], max: SLOTS.at(-1), required: hasType(SLOT_TYPES) }),
    group: integer({ min: 1, required: hasType(GROUP_TYPES) }),
  },
  { _id: false }
);

const schedulePreferenceSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    studentId: { type: String, required: true, trim: true }, // e.g. 58-1001, copied for display
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    // Position in the list is the priority: index 0 is the most important
    preferences: {
      type: [preferenceSchema],
      default: [],
      validate: {
        validator: (list) => list.length <= MAX_PREFERENCES,
        message: `At most ${MAX_PREFERENCES} preferences are allowed`,
      },
    },
    note: { type: String, trim: true, maxlength: MAX_NOTE_LENGTH, default: '' },
    // Goes up by one on every submission so reviewers can tell it changed
    version: integer({ min: 1, default: 1 }),
  },
  { timestamps: { createdAt: 'submittedAt', updatedAt: 'updatedAt' } }
);

// One set of preferences per student per term
schedulePreferenceSchema.index({ student: 1, term: 1 }, { unique: true });
schedulePreferenceSchema.index({ term: 1, updatedAt: -1 });

schedulePreferenceSchema.pre('validate', function () {
  this.preferences.forEach((p, i) => {
    if (SLOT_TYPES.includes(p.type) && p.fromSlot > p.toSlot) {
      this.invalidate(`preferences.${i}.toSlot`, 'toSlot must not be before fromSlot');
    }
  });
});

export default mongoose.model('SchedulePreference', schedulePreferenceSchema);
