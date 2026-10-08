// server/seed/createScheduleCollections.js
// Team 4 — creates the 6 schedule collections + their indexes in MongoDB.
// Safe to run more than once. Run from the server folder:
//   node seed/createScheduleCollections.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';

const models = [LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot];

try {
  await connectDB();
  for (const m of models) {
    await m.createCollection();
    await m.syncIndexes();
    console.log(`✓ ${m.collection.collectionName}`);
  }
  console.log('All Team 4 collections are ready.');
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}