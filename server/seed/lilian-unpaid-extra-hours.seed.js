// Seed: three approved-but-not-yet-paid extra-hours bills for Lilian Eskaros.
// Status: awaiting_payment_choice — she can go to Payment Requests and choose
//         "Pay now" (wallet or card) or "Add to next installment" for each one.
//
// Re-running wipes any existing awaiting_payment_choice bills and re-creates 3 fresh ones.
//
// Run with:
//   node --env-file=server/.env server/seed/lilian-unpaid-extra-hours.seed.js

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import { getNextReference } from '../src/modules/counters/counters.service.js';

const LILIAN_EMAIL = 'lilian.eskaros@student.guc.edu.eg';

async function seed() {
  await connectDB();
  console.log('Connected to MongoDB');

  // ── 1. Find Lilian ────────────────────────────────────────────────────────
  const lilian = await User.findOne({ gucEmail: LILIAN_EMAIL, role: 'student' });
  if (!lilian) {
    console.error(`Student not found: ${LILIAN_EMAIL}`);
    process.exit(1);
  }
  console.log(`Found student: ${lilian.fullName} (${lilian.studentId})`);

  // ── 2. Wipe existing awaiting_payment_choice bills for a clean slate ──────
  const deleted = await FinancialRecord.deleteMany({
    student: lilian._id,
    status: 'awaiting_payment_choice',
  });
  if (deleted.deletedCount > 0) {
    console.log(`Cleared ${deleted.deletedCount} existing unpaid bill(s).`);
  }

  // ── 3. Pick the most recent term (prefer Spring 2026/2027, else latest) ───
  const term =
    (await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' }).lean()) ??
    (await AcademicTerm.findOne().sort({ createdAt: -1 }).lean());
  if (!term) {
    console.error('No AcademicTerm found in DB. Run the terms seed first.');
    process.exit(1);
  }
  console.log(`Using term: ${term.season} ${term.academicYear}`);

  // ── 4. Find the coordinator for the decision snapshot ─────────────────────
  const coordinator = await User.findOne({ role: 'coordinator' }).lean();
  const coordinatorSnapshot = coordinator
    ? { userId: coordinator._id, name: coordinator.fullName, email: coordinator.gucEmail, role: 'coordinator' }
    : { name: 'Academic Coordinator', email: 'coordinator@guc.edu.eg', role: 'coordinator' };

  // ── 5. Pick courses — grab up to 6 so each request gets its own pair ─────
  const now = Date.now();
  const courses = await Course.find({ deletedAt: null }).limit(6).lean();
  if (courses.length < 1) {
    console.error('No courses found in DB. Run the curriculum seed first.');
    process.exit(1);
  }

  // ── 6. Helper: create one awaiting-payment request + financial record ─────
  async function seedRequest({ label, courseSlice, pricePerHour, hoursAgo }) {
    const pickedCourses = courseSlice;
    const extraReq = await ExtraHoursRequest.create({
      student: lilian._id,
      requestedBy: lilian.advisorId ?? lilian._id,
      term: term._id,
      courses: pickedCourses.map((c) => ({
        course: c._id,
        courseCode: c.code,
        courseName: c.name,
        creditHours: c.creditHours || 3,
        isRepeated: false,
      })),
      eligibilitySnapshot: {
        academicStanding: lilian.academicStanding || 'good_standing',
        standardAllowance: 28,
        graduatingWithinYear: false,
      },
      decision: 'Approved',
      decisionNote: `${label} — please choose your payment method.`,
      decidedBy: coordinatorSnapshot,
      decidedAt: new Date(now - 3_600_000 * hoursAgo),
      settlementOption: null,
      settlementStatus: 'awaiting_payment_choice',
      statusHistory: [
        { status: 'Pending',                 at: new Date(now - 3_600_000 * (hoursAgo + 24)), actor: coordinatorSnapshot },
        { status: 'Approved',                at: new Date(now - 3_600_000 * hoursAgo),        actor: coordinatorSnapshot },
        { status: 'awaiting_payment_choice', at: new Date(now - 3_600_000 * hoursAgo),        actor: coordinatorSnapshot },
      ],
    });

    const items = pickedCourses.map((c) => ({
      course: c._id,
      courseCode: c.code,
      creditHours: c.creditHours || 3,
      pricePerHour,
      subtotal: (c.creditHours || 3) * pricePerHour,
    }));
    const totalAmount = items.reduce((sum, it) => sum + it.subtotal, 0);
    const reference = await getNextReference('FIN');

    await FinancialRecord.create({
      reference,
      extraHoursRequest: extraReq._id,
      student: lilian._id,
      items,
      totalAmount,
      settlementOption: null,
      status: 'awaiting_payment_choice',
      statusHistory: [
        {
          from: null,
          to: 'awaiting_payment_choice',
          at: new Date(now - 3_600_000 * hoursAgo),
          actor: coordinatorSnapshot,
          note: 'Approved by coordinator — awaiting student payment choice',
        },
      ],
    });

    console.log(`  ✅ ${label}`);
    console.log(`     Ref: ${reference}  |  Courses: ${pickedCourses.map((c) => c.code).join(', ')}  |  Amount: ${(totalAmount / 100).toFixed(2)} EGP`);
    return reference;
  }

  // ── 7. Seed 3 separate unpaid requests ────────────────────────────────────
  console.log('\nSeeding 3 unpaid extra-hours requests...');

  // Request 1 — approved most recently (courses 0–1)
  await seedRequest({
    label: 'Request 1: Extra credit hours (most recent)',
    courseSlice: courses.slice(0, Math.min(2, courses.length)),
    pricePerHour: 80_000,
    hoursAgo: 6,
  });

  // Request 2 — approved yesterday (courses 2–3, or fall back to 0–1)
  await seedRequest({
    label: 'Request 2: Extra credit hours',
    courseSlice: courses.slice(Math.min(2, courses.length - 1), Math.min(4, courses.length)) .length
      ? courses.slice(Math.min(2, courses.length - 1), Math.min(4, courses.length))
      : courses.slice(0, 1),
    pricePerHour: 100_000,
    hoursAgo: 30,
  });

  // Request 3 — approved two days ago (courses 4–5, or fall back)
  await seedRequest({
    label: 'Request 3: Extra credit hours (oldest)',
    courseSlice: courses.length >= 5
      ? courses.slice(4, Math.min(6, courses.length))
      : courses.slice(0, 1),
    pricePerHour: 90_000,
    hoursAgo: 54,
  });

  console.log('\nLilian can now log in → Payment Requests — 3 unpaid bills are waiting.');

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
