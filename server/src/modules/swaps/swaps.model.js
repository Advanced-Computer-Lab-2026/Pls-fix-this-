// Model: a normal student's whole-schedule swap request (reqs 35-39; completed by req 37)
import mongoose from 'mongoose';
import { SWAP_STATUSES } from './swaps.rules.js';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

const swapRequestSchema = new Schema(
  {
    // the requester; Team 2's workflow status finds requests by this field name
    student:         { type: ObjectId, ref: 'User', required: true },
    termId:          { type: ObjectId, ref: 'AcademicTerm', required: true },
    // filled in from the processed schedule, never by the student (req 35)
    currentGroupId:  { type: ObjectId, ref: 'TutorialGroup', required: true },
    desiredGroupIds: { type: [{ type: ObjectId, ref: 'TutorialGroup' }], required: true },
    status:          { type: String, enum: SWAP_STATUSES, default: 'Open' },
    completedBy:     { type: ObjectId, ref: 'User' }, // the student who took the swap (req 37)
    completedAt:     { type: Date },
    // req 37: the group the completing student was in (the requester's is currentGroupId)
    completedFromGroupId: { type: ObjectId, ref: 'TutorialGroup' },
    withdrawnAt:     { type: Date },                  // req 39
    // why it was closed when the student didn't withdraw it themselves (req 37: completing another
    // student's request closes your own)
    closedReason:    { type: String, trim: true },
    expiredAt:       { type: Date },                  // the swap deadline passed while Open
  },
  { timestamps: true }
);

// One active (Open) request per student per term (req 35); closed ones are kept as history
swapRequestSchema.index(
  { student: 1, termId: 1 },
  { unique: true, partialFilterExpression: { status: 'Open' } }
);
// req 36: a term's open requests that want a given group
swapRequestSchema.index({ termId: 1, status: 1, desiredGroupIds: 1 });

export const SwapRequest =
  mongoose.models.SwapRequest || mongoose.model('SwapRequest', swapRequestSchema, 'swapRequests');
