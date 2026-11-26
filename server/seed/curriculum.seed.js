// Seed: loads the MET/DMET curriculum (seed/curriculum.csv) into the course catalogue through the
// same CSV import the administrator uses (req 128), so the seed and the import can never disagree.
// New codes are created, existing codes are UPDATED to the file's values and deleted ones brought
// back; nothing is removed. If any row has a problem nothing is saved and every problem is printed.
//
// Run from server/:
//   node seed/curriculum.seed.js --dry-run   only says what would happen
//   node seed/curriculum.seed.js             imports the file
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { importCourses } from '../src/modules/courses/courses.service.js';
import Course from '../src/modules/courses/courses.model.js';

// The bachelor project is taken in Winter (odd semester) or Spring (even semester), as the student
// chooses (req 60). The catalogue's import only lets humanities courses run in both seasons, so the
// file lists it in Spring (its semester 8) and both seasons are set here, after every import.
const BOTH_SEASONS = { 'BACH 800': ['Winter', 'Spring'] };

const dryRun = process.argv.includes('--dry-run');

try {
  const csv = await readFile(new URL('./curriculum.csv', import.meta.url), 'utf8');
  await connectDB();
  const result = await importCourses(csv, { dryRun });

  if (!result.valid) {
    console.error(result.message);
    for (const { row, code, problems } of result.errors) {
      console.error(`  row ${row} ${code ?? ''}: ${problems.join('; ')}`);
    }
    process.exitCode = 1;
  } else {
    console.log(dryRun ? 'Dry run: nothing was saved' : 'Curriculum imported');
    if (!dryRun) {
      for (const [code, offeringSeasons] of Object.entries(BOTH_SEASONS)) {
        const { modifiedCount } = await Course.updateOne({ code }, { $set: { offeringSeasons } });
        console.log(`  ${code}: offered in ${offeringSeasons.join(' and ')}${modifiedCount ? '' : ' (already)'}`);
      }
    }
    for (const kind of ['created', 'updated', 'restored']) {
      console.log(`  ${kind}: ${result[kind].length}${result[kind].length ? ` (${result[kind].join(', ')})` : ''}`);
    }
  }
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
