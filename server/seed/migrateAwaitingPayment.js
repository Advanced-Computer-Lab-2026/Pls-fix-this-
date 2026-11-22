// One-off migration: removes the old 'awaiting_payment' status.
//
// A bill used to move to Awaiting Payment as soon as the student started paying (a pay-now choice, a
// card checkout or a failed card payment), and could then no longer be deferred. Now a bill stays
// Awaiting Payment Choice until it is paid or deferred, so:
//   - bills in 'awaiting_payment' go back to 'awaiting_payment_choice' with no settlement option
//   - extra-hours requests in 'awaiting_payment', or 'failed' (a card payment failed, the bill is
//     still open), lose their settlement option; 'awaiting_payment' becomes 'awaiting_payment_choice'
//   - 'awaiting_payment' steps are removed from both statusHistory arrays (a bill step that started
//     from it now starts from 'awaiting_payment_choice')
// Safe to run more than once. Without --apply it only counts what it would change.
//
//   npm run migrate:awaiting-payment            (dry run)
//   npm run migrate:awaiting-payment -- --apply
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';

const OLD = 'awaiting_payment';
const CHOICE = 'awaiting_payment_choice';
const apply = process.argv.includes('--apply');

await connectDB();
console.log(`Database: ${mongoose.connection.name}${apply ? '' : ' (dry run: nothing is written)'}`);

const bills = FinancialRecord.collection;
const requests = ExtraHoursRequest.collection;

const billFilter = { $or: [{ status: OLD }, { 'statusHistory.to': OLD }, { 'statusHistory.from': OLD }] };
const billUpdate = [
  {
    $set: {
      settlementOption: { $cond: [{ $eq: ['$status', OLD] }, null, '$settlementOption'] },
      status: { $cond: [{ $eq: ['$status', OLD] }, CHOICE, '$status'] },
      statusHistory: {
        $map: {
          input: { $filter: { input: '$statusHistory', cond: { $ne: ['$$this.to', OLD] } } },
          in: {
            $mergeObjects: ['$$this', { from: { $cond: [{ $eq: ['$$this.from', OLD] }, CHOICE, '$$this.from'] } }],
          },
        },
      },
    },
  },
];

const requestFilter = {
  $or: [
    { settlementStatus: OLD },
    { settlementStatus: 'failed', settlementOption: { $ne: null } },
    { 'statusHistory.status': OLD },
  ],
};
const requestUpdate = [
  {
    $set: {
      settlementOption: { $cond: [{ $in: ['$settlementStatus', [OLD, 'failed']] }, null, '$settlementOption'] },
      settlementStatus: { $cond: [{ $eq: ['$settlementStatus', OLD] }, CHOICE, '$settlementStatus'] },
      statusHistory: { $filter: { input: '$statusHistory', cond: { $ne: ['$$this.status', OLD] } } },
    },
  },
];

console.log(`Bills to update:               ${await bills.countDocuments(billFilter)}`);
console.log(`  of which in awaiting_payment: ${await bills.countDocuments({ status: OLD })}`);
console.log(`Extra-hours requests to update: ${await requests.countDocuments(requestFilter)}`);
console.log(`  of which in awaiting_payment: ${await requests.countDocuments({ settlementStatus: OLD })}`);

if (apply) {
  const billResult = await bills.updateMany(billFilter, billUpdate);
  const requestResult = await requests.updateMany(requestFilter, requestUpdate);
  console.log(`Updated ${billResult.modifiedCount} bills and ${requestResult.modifiedCount} extra-hours requests`);

  const left = (await bills.countDocuments(billFilter)) + (await requests.countDocuments(requestFilter));
  console.log(left === 0 ? `No '${OLD}' left` : `${left} documents still mention '${OLD}'`);
}

await mongoose.disconnect();
