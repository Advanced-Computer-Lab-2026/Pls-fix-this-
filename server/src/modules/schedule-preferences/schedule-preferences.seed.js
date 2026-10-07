// Seed: creates two academic terms for testing req 57; skips any that exist, never deletes
// Run from server/:  node src/modules/schedule-preferences/schedule-preferences.seed.js
// Dates follow Team 3's term rules so the terms stay valid after their module is merged.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../../config/db.js';
import { getAcademicTermModel } from './schedule-preferences.model.js';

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
  const AcademicTerm = getAcademicTermModel();

  for (const data of TERMS) {
    const { academicYear, season } = data;
    const existing = await AcademicTerm.findOne({ academicYear, season });
    const term = existing ?? (await AcademicTerm.create(data));
    const open = new Date() <= new Date(term.advisingDeadline);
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
