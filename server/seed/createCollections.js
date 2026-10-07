// Creates every model's collection and indexes in MongoDB (run from server/)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import Counter from '../src/modules/counters/counter.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';

const models = [
  User,
  Wallet,
  LedgerEntry,
  Counter,
  FinancialRecord,
  Payment,
  DeferredCharge,
  AcademicRecord,
  RefreshToken,
];

async function run() {
  await connectDB();
  console.log(`Database: ${mongoose.connection.name}`);
  for (const model of models) {
    await model.createCollection();
    await model.createIndexes();
    const indexes = await model.collection.indexes();
    console.log(`${model.collection.name}: ${indexes.map((i) => i.name).join(', ')}`);
  }
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
