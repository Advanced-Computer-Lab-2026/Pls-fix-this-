// Model: last sequence number used per reference prefix (WTX-, PAY-, FIN-, DEF-, RFD-)
import mongoose from 'mongoose';
import { integer } from '../../core/utils/schemaHelpers.js';

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true, enum: ['WTX', 'PAY', 'FIN', 'DEF', 'RFD'] },
    seq: integer({ default: 0 }),
  },
  { versionKey: false }
);

export default mongoose.model('Counter', counterSchema);
