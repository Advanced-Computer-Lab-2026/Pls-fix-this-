import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;



 //   e.g. "CS, semester 5, lecture group 1" in Winter 2026
const lectureGroupSchema = new Schema(
  {
    termId:          { type: ObjectId, ref: 'AcademicTerm', required: true },
    major:           { type: String, enum: ['CSEN', 'DMET'], required: true }, // same values as Team 3's MAJORS
    semester:        { type: Number, min: 1, max: 10, required: true },
    lectureGroupNum: { type: Number, min: 1, required: true },
    createdBy:       { type: ObjectId, ref: 'User' },
    updatedBy:       { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);
lectureGroupSchema.index({ termId: 1, major: 1, semester: 1, lectureGroupNum: 1 }, { unique: true });


const lectureGroupSlotSchema = new Schema(
  {
    lectureGroupId: { type: ObjectId, ref: 'LectureGroup', required: true },
    slotId:         { type: ObjectId, ref: 'Slot', required: true },
  },
  { timestamps: true }
);
lectureGroupSlotSchema.index({ lectureGroupId: 1, slotId: 1 }, { unique: true });
lectureGroupSlotSchema.index({ slotId: 1 });

const tutorialGroupSchema = new Schema(
  {
    lectureGroupId: { type: ObjectId, ref: 'LectureGroup', required: true },
    tutorialNum:    { type: Number, min: 1, required: true },
    status:         { type: String, enum: ['Draft', 'Published'], default: 'Draft' }, // req 30
    createdBy:      { type: ObjectId, ref: 'User' },
    updatedBy:      { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);
tutorialGroupSchema.index({ lectureGroupId: 1, tutorialNum: 1 }, { unique: true });


const tutorialGroupSlotSchema = new Schema(
  {
    tutorialGroupId: { type: ObjectId, ref: 'TutorialGroup', required: true },
    slotId:          { type: ObjectId, ref: 'Slot', required: true },
  },
  { timestamps: true }
);
tutorialGroupSlotSchema.index({ tutorialGroupId: 1, slotId: 1 }, { unique: true });
tutorialGroupSlotSchema.index({ slotId: 1 });

/* ------------------------------------------------------------------ *
 * 5. Schedule  — one per student per term (shared with Teams 2 & 5)
 *    Normal student:   created from a published template, status Processed
 *    Advising student: Draft -> Ready for Student Review -> Processed (-> reopened back to Draft, req 82) (Sprint 2)
 *
 *    Field names and values match what Team 2's workflow status reads
 *    (student_list/services/workflowContext.service.js, workflowStatus.service.js)
 *    and the User model's studentType — change them together, not here alone.
 * ------------------------------------------------------------------ */
export const SCHEDULE_STATUSES = ['Draft', 'Ready for Student Review', 'Processed', 'Reopened'];

const scheduleSchema = new Schema(
  {
    student:         { type: ObjectId, ref: 'User', required: true },
    termId:          { type: ObjectId, ref: 'AcademicTerm', required: true },
    studentType:     { type: String, enum: ['normal', 'advising'], required: true },
    tutorialGroupId: { type: ObjectId, ref: 'TutorialGroup', default: null }, // Normal students only
    status:          { type: String, enum: SCHEDULE_STATUSES, default: 'Draft' },
    version:         { type: Number, default: 0 }, // +1 on every processing (Sprint 2 reqs 81, 123)
    processedAt:     { type: Date },
    reopenReason:    { type: String, trim: true }, // req 82: why it was last reopened
    reopenedAt:      { type: Date },
    createdBy:       { type: ObjectId, ref: 'User' },
    updatedBy:       { type: ObjectId, ref: 'User' },
  },
  { timestamps: true }
);
scheduleSchema.index({ student: 1, termId: 1 }, { unique: true });
scheduleSchema.index({ tutorialGroupId: 1 });


const scheduleSlotSchema = new Schema(
  {
    scheduleId: { type: ObjectId, ref: 'Schedule', required: true },
    slotId:     { type: ObjectId, ref: 'Slot', required: true },
  },
  { timestamps: true }
);
scheduleSlotSchema.index({ scheduleId: 1, slotId: 1 }, { unique: true });
scheduleSlotSchema.index({ slotId: 1 });


const model = (name, schema, collection) =>
  mongoose.models[name] || mongoose.model(name, schema, collection);

export const LectureGroup      = model('LectureGroup', lectureGroupSchema, 'lectureGroups');
export const LectureGroupSlot  = model('LectureGroupSlot', lectureGroupSlotSchema, 'lectureGroupSlots');
export const TutorialGroup     = model('TutorialGroup', tutorialGroupSchema, 'tutorialGroups');
export const TutorialGroupSlot = model('TutorialGroupSlot', tutorialGroupSlotSchema, 'tutorialGroupSlots');
export const Schedule          = model('Schedule', scheduleSchema, 'schedules');
export const ScheduleSlot      = model('ScheduleSlot', scheduleSlotSchema, 'scheduleSlots');