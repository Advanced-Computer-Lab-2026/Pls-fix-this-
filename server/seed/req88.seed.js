// Req 88 demo seed: creates approved ExtraHoursRequests + FinancialRecords for the
// test advising student so the Wallet page shows the "Approved Extra-Hours Requests" section.
//
// Safe to run multiple times: existing records are detected and skipped.
// Run from the repo root:
//   node --env-file=server/.env server/seed/req88.seed.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import { getNextReference } from '../src/modules/counters/counters.service.js';

// ─── target advising student emails ───────────────────────────────────────────
// Add more emails here if you want to seed other students too
const TARGET_EMAILS = [
  'test.advising@student.guc.edu.eg', // teams12 checklist student
  'lilian.eskaros@student.guc.edu.eg', // evaluation DB
];

async function getOrFindTerm() {
  // Try to find the latest term
  let term = await (AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' }).lean()
    // Spring 2026/2027, the term these records were always made in (newer test terms exist now)
    ?? AcademicTerm.findOne().sort({ createdAt: -1 }).lean());
  return term;
}

async function findCoordinatorOrAdmin() {
  return (
    (await User.findOne({ role: 'coordinator' }).lean()) ||
    (await User.findOne({ role: 'administrator' }).lean())
  );
}

async function seedForStudent(student, term, coordinator, courses) {
  const existing = await ExtraHoursRequest.findOne({
    student: student._id,
    decision: 'Approved',
  }).lean();

  if (existing) {
    console.log(
      `  ✓ ${student.gucEmail}: already has an approved ExtraHoursRequest (${existing._id})`
    );
    // Ensure a FinancialRecord exists
    const finExists = await FinancialRecord.findOne({ extraHoursRequest: existing._id }).lean();
    if (!finExists) {
      await createFinancialRecord(existing, student, coordinator);
      console.log(`    → Created missing FinancialRecord for existing request`);
    } else {
      console.log(`    → FinancialRecord already exists (${finExists.reference})`);
    }
    return;
  }

  // Pick 2 courses (1 repeated, 1 new) from available courses
  // Prefer courses not already in the student's major at a lower semester
  const pickedCourses = courses.slice(0, 2);
  if (pickedCourses.length === 0) {
    console.warn(`  ✗ ${student.gucEmail}: no courses found — skipping`);
    return;
  }

  const requestedHours = pickedCourses.reduce((sum, c) => sum + c.creditHours, 0);

  const coordinator_snapshot = coordinator
    ? { userId: coordinator._id, name: coordinator.fullName, email: coordinator.gucEmail, role: coordinator.role }
    : undefined;

  const extraHoursReq = await ExtraHoursRequest.create({
    student: student._id,
    requestedBy: student.advisorId || student._id, // the student's advisor; fall back to student if no advisor
    term: term._id,
    courses: pickedCourses.map((c, i) => ({
      course: c._id,
      courseCode: c.code,
      courseName: c.name,
      creditHours: c.creditHours,
      isRepeated: i === 0, // first course is marked "repeated" (costs more)
    })),
    eligibilitySnapshot: {
      academicStanding: student.academicStanding || 'good_standing',
      standardAllowance: 27,
      graduatingWithinYear: (student.currentSemester || 7) >= 8,
    },
    decision: 'Approved',
    decisionNote: 'Approved by coordinator (seeded for Req 88 demo)',
    decidedBy: coordinator_snapshot,
    decidedAt: new Date(),
    statusHistory: [
      {
        status: 'Pending',
        at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        actor: { userId: student.advisorId || student._id, name: 'Seed', email: 'seed@guc.edu.eg', role: 'advisor' },
        note: 'Request submitted (seeded)',
      },
      {
        status: 'Approved',
        at: new Date(),
        actor: coordinator_snapshot,
        note: 'Approved by coordinator (seeded for Req 88 demo)',
      },
    ],
  });

  console.log(`  ✓ ${student.gucEmail}: created ExtraHoursRequest ${extraHoursReq._id}`);

  await createFinancialRecord(extraHoursReq, student, coordinator);
}

async function createFinancialRecord(extraHoursReq, student, coordinator) {
  const existing = await FinancialRecord.findOne({ extraHoursRequest: extraHoursReq._id }).lean();
  if (existing) {
    console.log(`    → FinancialRecord already exists (${existing.reference})`);
    return existing;
  }

  const reference = await getNextReference('FIN');

  const items = (extraHoursReq.courses || []).map((c) => {
    const isRepeated = Boolean(c.isRepeated);
    const priceEGP = isRepeated ? 1000 : 800;
    const pricePerHour = priceEGP * 100; // piasters
    const creditHours = c.creditHours || 3;
    const subtotal = creditHours * pricePerHour;
    return {
      course: c.course,
      courseCode: c.courseCode || '—',
      creditHours,
      pricePerHour,
      subtotal,
    };
  });

  const totalAmount = items.reduce((sum, it) => sum + it.subtotal, 0);

  const coordinator_snapshot = coordinator
    ? { userId: coordinator._id, name: coordinator.fullName, email: coordinator.gucEmail, role: coordinator.role }
    : undefined;

  const record = await FinancialRecord.create({
    reference,
    extraHoursRequest: extraHoursReq._id,
    student: student._id,
    items,
    totalAmount,
    settlementOption: null,
    status: 'awaiting_payment_choice',
    statusHistory: [
      {
        from: null,
        to: 'awaiting_payment_choice',
        at: new Date(),
        actor: coordinator_snapshot,
        note: 'Created upon Coordinator approval (seeded for Req 88 demo)',
      },
    ],
  });

  console.log(`    → Created FinancialRecord ${record.reference} (total: ${(totalAmount / 100).toFixed(2)} EGP)`);
  return record;
}

async function seed() {
  await connectDB();
  console.log('Connected to MongoDB\n');

  const term = await getOrFindTerm();
  if (!term) {
    console.error('No AcademicTerm found. Run terms.seed.js first.');
    process.exit(1);
  }
  console.log(`Using term: ${term.academicYear} ${term.season} (${term._id})\n`);

  const coordinator = await findCoordinatorOrAdmin();
  if (!coordinator) console.warn('No coordinator/admin found — actor snapshots will be empty');

  // Load some courses to use as requested extra courses
  const courses = await Course.find({ deletedAt: null }).limit(10).lean();
  if (courses.length < 2) {
    console.error('Not enough courses. Run curriculum.seed.js first.');
    process.exit(1);
  }

  for (const email of TARGET_EMAILS) {
    const student = await User.findOne({ gucEmail: email, role: 'student' }).lean();
    if (!student) {
      console.log(`  — ${email}: not found in DB, skipping`);
      continue;
    }
    console.log(`Seeding for ${student.fullName} (${email})`);
    await seedForStudent(student, term, coordinator, courses);
  }

  console.log('\nReq 88 seed complete.');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
