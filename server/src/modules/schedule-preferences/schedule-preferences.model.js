// Model: one advising student's scheduling preferences for one academic term
import mongoose from 'mongoose';
import { integer, USER_MODEL } from '../../core/utils/schemaHelpers.js';
import { DAYS, SLOTS, SECTIONS, SECTION_KEYS, MAX_NOTE_LENGTH } from './schedule-preferences.rules.js';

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

// Priority inside its own section: 1 is the most important
const priority = integer({ min: 1, required: true });
const slot = integer({ min: SLOTS[0], max: SLOTS.at(-1), required: true });

// One schema per kind of item
const ITEM_SCHEMAS = {
  day: new mongoose.Schema({ day: { type: String, enum: DAYS, required: true }, priority }, { _id: false }),
  slots: new mongoose.Schema(
    {
      fromSlot: slot,
      toSlot: slot,
      day: { type: String, enum: [...DAYS, null], default: null }, // null = every day
      priority,
    },
    { _id: false }
  ),
  group: new mongoose.Schema({ group: integer({ min: 1, required: true }), priority }, { _id: false }),
};

// preferredDays, avoidedDays, daysOff, preferredTimes, avoidedTimes, preferredGroups
const sectionFields = Object.fromEntries(
  SECTION_KEYS.map((key) => [key, { type: [ITEM_SCHEMAS[SECTIONS[key].kind]], default: [] }])
);

const schedulePreferenceSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    studentId: { type: String, required: true, trim: true }, // e.g. 58-1001, copied for display
    term: { type: ObjectId, ref: ACADEMIC_TERM_MODEL, required: true },
    ...sectionFields,
    note: { type: String, trim: true, maxlength: MAX_NOTE_LENGTH, default: '' },
    // Goes up by one on every submission so reviewers can tell it changed
    version: integer({ min: 1, default: 1 }),
    // Old single-list format (position = priority); read and converted by the service,
    // removed on the student's next submission
    preferences: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  },
  { timestamps: { createdAt: 'submittedAt', updatedAt: 'updatedAt' } }
);

// One set of preferences per student per term
schedulePreferenceSchema.index({ student: 1, term: 1 }, { unique: true });
schedulePreferenceSchema.index({ term: 1, updatedAt: -1 });

schedulePreferenceSchema.pre('validate', function () {
  for (const key of ['preferredTimes', 'avoidedTimes']) {
    this[key].forEach((item, i) => {
      if (item.fromSlot > item.toSlot) this.invalidate(`${key}.${i}.toSlot`, 'toSlot must not be before fromSlot');
    });
  }
});

export default mongoose.model('SchedulePreference', schedulePreferenceSchema);
