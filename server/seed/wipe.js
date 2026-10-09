// Empties EVERY collection of the database in MONGO_URI, so the evaluation data can be seeded onto a
// clean database. Documents are deleted; collections and indexes stay (unique emails, student IDs...).
// Irreversible: it refuses to run without --yes.
// Run from server/:  node seed/wipe.js --yes   then   npm run seed:evaluation
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';

if (!process.argv.includes('--yes')) {
  console.error('Refusing to wipe without --yes. This deletes every document in the database in MONGO_URI.');
  process.exit(1);
}

try {
  await connectDB();
  const db = mongoose.connection.db;
  const collections = (await db.listCollections().toArray()).map((c) => c.name).filter((name) => !name.startsWith('system.'));
  console.log(`wiping database "${db.databaseName}" (${collections.length} collections)`);
  for (const name of collections.sort()) {
    const { deletedCount } = await db.collection(name).deleteMany({});
    console.log(`  ${name.padEnd(28)} ${deletedCount} deleted`);
  }
} finally {
  await mongoose.disconnect();
}
