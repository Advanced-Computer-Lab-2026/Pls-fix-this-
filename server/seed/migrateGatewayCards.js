// One-off migration: the saved gateway cards move from the home-made sandbox bank to Stripe's test cards.
//
// The old cards had random numbers (unique across students), a security-code hash, a balance and a
// status. The Stripe cards are the same five public test numbers for every student, so:
//   1. the unique index on number (number_1) is dropped, or the second student's cards are refused;
//   2. the old cards are deleted. Each student is issued the Stripe cards the next time they open the
//      card page (GET /api/gateway/cards).
// Payments, wallets and ledger entries are not touched. Safe to run more than once.
//
//   npm run migrate:gateway-cards
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import GatewayCard from '../src/modules/gateway/gatewayCard.model.js';
import { STARTER_NUMBERS } from '../src/modules/gateway/gateway.rules.js';

const OLD_INDEX = 'number_1';

await connectDB();
console.log(`Database: ${mongoose.connection.name}`);

await GatewayCard.createCollection();
const existing = (await GatewayCard.collection.indexes()).map((index) => index.name);
if (existing.includes(OLD_INDEX)) {
  await GatewayCard.collection.dropIndex(OLD_INDEX);
  console.log(`Dropped ${OLD_INDEX}`);
} else {
  console.log(`${OLD_INDEX} is not there (already migrated)`);
}

const { deletedCount } = await GatewayCard.deleteMany({ number: { $nin: STARTER_NUMBERS } });
console.log(`Deleted ${deletedCount} card(s) from the old sandbox bank`);

await GatewayCard.createIndexes();
console.log('GatewayCard indexes are up to date:');
for (const index of await GatewayCard.collection.indexes()) console.log(`  ${index.name}`);

await mongoose.disconnect();
