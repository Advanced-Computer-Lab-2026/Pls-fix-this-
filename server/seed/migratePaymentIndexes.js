// One-off migration: replaces the two "one payment per bill" indexes on payments.
//
// The old pair (one_paid_per_financialRecord, one_pending_per_financialRecord) covered every payment,
// so payments with no bill (wallet top-ups) all counted as one bill and the second one was refused
// with a duplicate-key error. The new pair (one_paid_per_bill, one_pending_per_bill) only covers
// payments that have a bill. Safe to run more than once; it changes no documents.
//
//   npm run migrate:payment-indexes
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Payment from '../src/modules/payments/payment.model.js';

const OLD_INDEXES = ['one_paid_per_financialRecord', 'one_pending_per_financialRecord'];

await connectDB();
console.log(`Database: ${mongoose.connection.name}`);

await Payment.createCollection();
const existing = (await Payment.collection.indexes()).map((index) => index.name);
for (const name of OLD_INDEXES) {
  if (existing.includes(name)) {
    await Payment.collection.dropIndex(name);
    console.log(`Dropped ${name}`);
  } else {
    console.log(`${name} is not there (already migrated)`);
  }
}

await Payment.createIndexes();
console.log('Payment indexes are up to date:');
for (const index of await Payment.collection.indexes()) console.log(`  ${index.name}`);

await mongoose.disconnect();
