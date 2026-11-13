// Model: one automatically recorded schedule processing or reopening action (reqs 123-126).
// Entries are only ever added, never edited. Staff details are copied at the moment of the action
// so the history still shows who did it after a rename, deactivation or advisor removal.
import mongoose from 'mongoose';
import { integer, actorSnapshotSchema, USER_MODEL } from '../../core/utils/schemaHelpers.js';
import { ACTION_TYPES } from './activity-history.rules.js';

const { ObjectId } = mongoose.Schema.Types;

const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    // University ID copied at the time, e.g. 58-1001 (shown in every entry, searched by req 125)
    studentId: { type: String, required: true, trim: true },
    schedule: { type: ObjectId, ref: 'Schedule', required: true },
    scheduleVersion: integer({ required: true, min: 0 }),
    action: { type: String, enum: ACTION_TYPES, required: true },
    // { userId, name, email, role } of the staff member who acted
    staff: { type: actorSnapshotSchema, required: true },
    // Only for reopening
    reason: {
      type: String,
      trim: true,
      required() {
        return this.action === 'reopened';
      },
    },
  },
  // createdAt is the date and time of the action
  { timestamps: { createdAt: true, updatedAt: false } }
);

scheduleActivitySchema.index({ createdAt: -1 });
scheduleActivitySchema.index({ action: 1, createdAt: -1 });
scheduleActivitySchema.index({ student: 1, createdAt: -1 });

export default mongoose.model('ScheduleActivity', scheduleActivitySchema);
