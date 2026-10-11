// Seed: creates the two academic terms Team 5's features are tried with; skips any that exist
// (same year and season), never deletes. Winter 2026/2027 is the running term (current courses,
// req 54 and 61); Spring 2026/2027's advising deadline is still ahead (preferences, req 57).
// Run from server/:  node seed/terms.seed.js   (or npm run seed:team5 for all Team 5 seeds)
// Dates follow Team 3's term rules (academicTerms.rules.js).
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { createTerm } from '../src/modules/academicTerms/academicTerms.service.js';
import { isBeforeDeadline } from '../src/modules/academicTerms/academicTerms.rules.js';

const TERMS = [
  {
    // Advising deadline has passed: submitting preferences is refused
    academicYear: '2026/2027',
    season: 'Winter',
    startDate: '2026-09-12',
    endDate: '2027-01-23',
    teachingStartDate: '2026-09-19',
    teachingEndDate: '2027-01-02',
    registrationStartDate: '2026-08-20',
    registrationEndDate: '2026-09-10',
    advisingDeadline: '2026-09-15',
    swapDeadline: '2026-09-25',
  },
  {
    // Advising deadline is still ahead: preferences can be submitted
    academicYear: '2026/2027',
    season: 'Spring',
    startDate: '2027-02-06',
    endDate: '2027-06-19',
    teachingStartDate: '2027-02-13',
    teachingEndDate: '2027-05-29',
    registrationStartDate: '2027-01-10',
    registrationEndDate: '2027-02-04',
    advisingDeadline: '2027-01-31T21:59:59Z', // end of 31 Jan 2027, Cairo time
    swapDeadline: '2027-02-20',
  },
];

async function seed() {
  await connectDB();

  for (const data of TERMS) {
    const { academicYear, season } = data;
    const existing = await AcademicTerm.findOne({ academicYear, season });
    let term = existing;
    if (!term) {
      try {
        // Team 3's service applies their date rules and refuses a term overlapping another
        term = await createTerm(data);
      } catch (err) {
        console.log(`skipped  ${season} ${academicYear}: ${err.message}`);
        continue;
      }
    }
    const open = isBeforeDeadline(term, 'advising');
    console.log(
      `${existing ? 'exists ' : 'created'}  ${season} ${academicYear}  id=${term._id}  ` +
        `advising deadline ${new Date(term.advisingDeadline).toISOString()} (${open ? 'open' : 'closed'})`
    );
  }
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
