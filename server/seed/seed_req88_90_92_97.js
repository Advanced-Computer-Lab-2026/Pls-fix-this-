// Seed script for Req 88, 90, 92, and 97:
// Creates diverse extra-hours requests, financial records, payments, and deferred charges
// for advising students (e.g., lilian.eskaros@student.guc.edu.eg and test.advising@student.guc.edu.eg).
//
// Records seeded:
// 1. Req 88 & 90: An approved record awaiting settlement choice (status: 'awaiting_payment_choice', settlementOption: null).
// 2. Req 90 & 97: A record where student chose 'pay_now' and paid (status: 'paid', settlementOption: 'pay_now', linked Payment).
// 3. Req 92 & 97: A record where student chose 'next_installment' (status: 'deferred', settlementOption: 'next_installment', linked DeferredCharge).
// 4. Req 92 & 97: A record where a deferred charge was cancelled (status: 'deferred_cancelled', linked DeferredCharge with status 'cancelled').
//
// Run with:
//   node --env-file=server/.env server/seed/seed_req88_90_92_97.js

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
import { getNextReference } from '../src/modules/counters/counters.service.js';

const TARGET_EMAILS = [
  'lilian.eskaros@student.guc.edu.eg',
  'test.advising@student.guc.edu.eg',
  'youssef.samir@student.guc.edu.eg',
];

async function seed() {
  await connectDB();
  console.log('Connected to MongoDB');

  const term = await AcademicTerm.findOne().sort({ createdAt: -1 }).lean();
  if (!term) {
    console.error('No AcademicTerm found.');
    process.exit(1);
  }

  const coordinator = await User.findOne({ role: 'coordinator' }).lean();
  const coordinatorSnapshot = coordinator
    ? {
        userId: coordinator._id,
        name: coordinator.fullName,
        email: coordinator.gucEmail,
        role: coordinator.role,
      }
    : {
        name: 'Academic Coordinator',
        email: 'coordinator@guc.edu.eg',
        role: 'coordinator',
      };

  const courses = await Course.find({ deletedAt: null }).limit(6).lean();
  if (courses.length < 2) {
    console.error('Not enough courses found in DB.');
    process.exit(1);
  }

  for (const email of TARGET_EMAILS) {
    const student = await User.findOne({ gucEmail: email, role: 'student' });
    if (!student) {
      console.log(`Student not found: ${email}, skipping...`);
      continue;
    }

    console.log(`\n========================================`);
    console.log(`Seeding data for ${student.fullName} (${email})`);
    console.log(`========================================`);

    const studentSnapshot = {
      userId: student._id,
      name: student.fullName,
      email: student.gucEmail,
      role: 'student',
    };

    // Clean up previously seeded extra-hours/financial records for a clean demonstration
    const oldExtraReqs = await ExtraHoursRequest.find({ student: student._id });
    const oldReqIds = oldExtraReqs.map((r) => r._id);
    await FinancialRecord.deleteMany({ student: student._id });
    await Payment.deleteMany({ student: student._id });
    await DeferredCharge.deleteMany({ student: student._id });
    await ExtraHoursRequest.deleteMany({ student: student._id });
    console.log(`Cleared previous test extra-hours & financial records for ${student.fullName}.`);

    // -------------------------------------------------------------------------
    // Record 1: Req 88 & 90 (Awaiting Payment Choice)
    // Allows testing: View in Wallet (Req 88), View Details, Select Pay Now or Next Installment (Req 90)
    // -------------------------------------------------------------------------
    const coursePair1 = [courses[0], courses[1]];
    const extraReq1 = await ExtraHoursRequest.create({
      student: student._id,
      requestedBy: student.advisorId || student._id,
      term: term._id,
      courses: [
        {
          course: coursePair1[0]._id,
          courseCode: coursePair1[0].code,
          courseName: coursePair1[0].name,
          creditHours: coursePair1[0].creditHours || 3,
          isRepeated: false,
        },
        {
          course: coursePair1[1]._id,
          courseCode: coursePair1[1].code,
          courseName: coursePair1[1].name,
          creditHours: coursePair1[1].creditHours || 3,
          isRepeated: true,
        },
      ],
      eligibilitySnapshot: {
        academicStanding: student.academicStanding || 'good_standing',
        standardAllowance: 28,
        graduatingWithinYear: true,
      },
      decision: 'Approved',
      decisionNote: 'Coordinator approval for extra credit hours',
      decidedBy: coordinatorSnapshot,
      decidedAt: new Date(Date.now() - 3600000 * 24),
      settlementOption: null,
      settlementStatus: 'awaiting_payment_choice',
      statusHistory: [
        { status: 'Pending', at: new Date(Date.now() - 3600000 * 48), actor: coordinatorSnapshot },
        { status: 'Approved', at: new Date(Date.now() - 3600000 * 24), actor: coordinatorSnapshot },
        { status: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 24), actor: coordinatorSnapshot },
      ],
    });

    const ref1 = await getNextReference('FIN');
    const items1 = [
      {
        course: coursePair1[0]._id,
        courseCode: coursePair1[0].code,
        creditHours: coursePair1[0].creditHours || 3,
        pricePerHour: 80000,
        subtotal: (coursePair1[0].creditHours || 3) * 80000,
      },
      {
        course: coursePair1[1]._id,
        courseCode: coursePair1[1].code,
        creditHours: coursePair1[1].creditHours || 3,
        pricePerHour: 100000,
        subtotal: (coursePair1[1].creditHours || 3) * 100000,
      },
    ];
    const total1 = items1.reduce((sum, it) => sum + it.subtotal, 0);

    const finRecord1 = await FinancialRecord.create({
      reference: ref1,
      extraHoursRequest: extraReq1._id,
      student: student._id,
      items: items1,
      totalAmount: total1,
      settlementOption: null,
      status: 'awaiting_payment_choice',
      statusHistory: [
        {
          from: null,
          to: 'awaiting_payment_choice',
          at: new Date(Date.now() - 3600000 * 24),
          actor: coordinatorSnapshot,
          note: 'Approved by Coordinator - student choice pending',
        },
      ],
    });
    console.log(`  [1] Seeded Record 1 (Req 88/90): ${finRecord1.reference} (Awaiting Payment Choice)`);

    // -------------------------------------------------------------------------
    // Record 2: Req 90, 97 (Paid via Pay Now)
    // -------------------------------------------------------------------------
    const coursePair2 = [courses[0]];
    const extraReq2 = await ExtraHoursRequest.create({
      student: student._id,
      requestedBy: student.advisorId || student._id,
      term: term._id,
      courses: [
        {
          course: coursePair2[0]._id,
          courseCode: coursePair2[0].code,
          courseName: coursePair2[0].name,
          creditHours: coursePair2[0].creditHours || 3,
          isRepeated: false,
        },
      ],
      eligibilitySnapshot: {
        academicStanding: student.academicStanding || 'good_standing',
        standardAllowance: 28,
        graduatingWithinYear: true,
      },
      decision: 'Approved',
      decisionNote: 'Approved earlier this term',
      decidedBy: coordinatorSnapshot,
      decidedAt: new Date(Date.now() - 3600000 * 72),
      settlementOption: 'pay_now',
      settlementStatus: 'paid',
      statusHistory: [
        { status: 'Pending', at: new Date(Date.now() - 3600000 * 96), actor: coordinatorSnapshot },
        { status: 'Approved', at: new Date(Date.now() - 3600000 * 72), actor: coordinatorSnapshot },
        { status: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 72), actor: coordinatorSnapshot },
        { status: 'awaiting_payment', at: new Date(Date.now() - 3600000 * 60), actor: studentSnapshot },
        { status: 'paid', at: new Date(Date.now() - 3600000 * 50), actor: studentSnapshot },
      ],
    });

    const ref2 = await getNextReference('FIN');
    const items2 = [
      {
        course: coursePair2[0]._id,
        courseCode: coursePair2[0].code,
        creditHours: coursePair2[0].creditHours || 3,
        pricePerHour: 80000,
        subtotal: (coursePair2[0].creditHours || 3) * 80000,
      },
    ];
    const total2 = items2.reduce((sum, it) => sum + it.subtotal, 0);

    const finRecord2 = await FinancialRecord.create({
      reference: ref2,
      extraHoursRequest: extraReq2._id,
      student: student._id,
      items: items2,
      totalAmount: total2,
      settlementOption: 'pay_now',
      status: 'paid',
      statusHistory: [
        { from: null, to: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 72), actor: coordinatorSnapshot },
        { from: 'awaiting_payment_choice', to: 'awaiting_payment', at: new Date(Date.now() - 3600000 * 60), actor: studentSnapshot, note: 'Pay now chosen' },
        { from: 'awaiting_payment', to: 'paid', at: new Date(Date.now() - 3600000 * 50), actor: studentSnapshot, note: 'Paid successfully' },
      ],
    });

    const payRef = await getNextReference('PAY');
    await Payment.create({
      reference: payRef,
      financialRecord: finRecord2._id,
      student: student._id,
      method: 'wallet',
      amount: total2,
      status: 'paid',
      paidAt: new Date(Date.now() - 3600000 * 50),
    });
    console.log(`  [2] Seeded Record 2 (Req 90/97): ${finRecord2.reference} (Paid via Wallet)`);

    // -------------------------------------------------------------------------
    // Record 3: Req 92, 97 (Deferred to Next Installment)
    // -------------------------------------------------------------------------
    const coursePair3 = [courses[1] || courses[0]];
    const extraReq3 = await ExtraHoursRequest.create({
      student: student._id,
      requestedBy: student.advisorId || student._id,
      term: term._id,
      courses: [
        {
          course: coursePair3[0]._id,
          courseCode: coursePair3[0].code,
          courseName: coursePair3[0].name,
          creditHours: coursePair3[0].creditHours || 3,
          isRepeated: true,
        },
      ],
      eligibilitySnapshot: {
        academicStanding: student.academicStanding || 'good_standing',
        standardAllowance: 28,
        graduatingWithinYear: true,
      },
      decision: 'Approved',
      decisionNote: 'Deferred option request',
      decidedBy: coordinatorSnapshot,
      decidedAt: new Date(Date.now() - 3600000 * 30),
      settlementOption: 'next_installment',
      settlementStatus: 'deferred',
      statusHistory: [
        { status: 'Pending', at: new Date(Date.now() - 3600000 * 40), actor: coordinatorSnapshot },
        { status: 'Approved', at: new Date(Date.now() - 3600000 * 30), actor: coordinatorSnapshot },
        { status: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 30), actor: coordinatorSnapshot },
        { status: 'deferred', at: new Date(Date.now() - 3600000 * 20), actor: studentSnapshot },
      ],
    });

    const ref3 = await getNextReference('FIN');
    const items3 = [
      {
        course: coursePair3[0]._id,
        courseCode: coursePair3[0].code,
        creditHours: coursePair3[0].creditHours || 3,
        pricePerHour: 100000,
        subtotal: (coursePair3[0].creditHours || 3) * 100000,
      },
    ];
    const total3 = items3.reduce((sum, it) => sum + it.subtotal, 0);

    const finRecord3 = await FinancialRecord.create({
      reference: ref3,
      extraHoursRequest: extraReq3._id,
      student: student._id,
      items: items3,
      totalAmount: total3,
      settlementOption: 'next_installment',
      status: 'deferred',
      statusHistory: [
        { from: null, to: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 30), actor: coordinatorSnapshot },
        { from: 'awaiting_payment_choice', to: 'deferred', at: new Date(Date.now() - 3600000 * 20), actor: studentSnapshot, note: 'Deferred to next tuition installment' },
      ],
    });

    const defRef1 = await getNextReference('DEF');
    await DeferredCharge.create({
      reference: defRef1,
      financialRecord: finRecord3._id,
      student: student._id,
      amount: total3,
      installmentLabel: 'Spring 2026 Tuition Installment #2',
      status: 'pending',
    });
    console.log(`  [3] Seeded Record 3 (Req 92/97): ${finRecord3.reference} (Deferred to Installment, Ref: ${defRef1})`);

    // -------------------------------------------------------------------------
    // Record 4: Req 92, 97 (Deferred Cancelled)
    // -------------------------------------------------------------------------
    const coursePair4 = [courses[0]];
    const extraReq4 = await ExtraHoursRequest.create({
      student: student._id,
      requestedBy: student.advisorId || student._id,
      term: term._id,
      courses: [
        {
          course: coursePair4[0]._id,
          courseCode: coursePair4[0].code,
          courseName: coursePair4[0].name,
          creditHours: coursePair4[0].creditHours || 2,
          isRepeated: false,
        },
      ],
      eligibilitySnapshot: {
        academicStanding: student.academicStanding || 'good_standing',
        standardAllowance: 28,
        graduatingWithinYear: true,
      },
      decision: 'Approved',
      decisionNote: 'Previously deferred then cancelled',
      decidedBy: coordinatorSnapshot,
      decidedAt: new Date(Date.now() - 3600000 * 120),
      settlementOption: 'next_installment',
      settlementStatus: 'deferred_cancelled',
      statusHistory: [
        { status: 'Pending', at: new Date(Date.now() - 3600000 * 130), actor: coordinatorSnapshot },
        { status: 'Approved', at: new Date(Date.now() - 3600000 * 120), actor: coordinatorSnapshot },
        { status: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 120), actor: coordinatorSnapshot },
        { status: 'deferred', at: new Date(Date.now() - 3600000 * 110), actor: studentSnapshot },
        { status: 'deferred_cancelled', at: new Date(Date.now() - 3600000 * 90), actor: coordinatorSnapshot },
      ],
    });

    const ref4 = await getNextReference('FIN');
    const items4 = [
      {
        course: coursePair4[0]._id,
        courseCode: coursePair4[0].code,
        creditHours: coursePair4[0].creditHours || 2,
        pricePerHour: 80000,
        subtotal: (coursePair4[0].creditHours || 2) * 80000,
      },
    ];
    const total4 = items4.reduce((sum, it) => sum + it.subtotal, 0);

    const finRecord4 = await FinancialRecord.create({
      reference: ref4,
      extraHoursRequest: extraReq4._id,
      student: student._id,
      items: items4,
      totalAmount: total4,
      settlementOption: 'next_installment',
      status: 'deferred_cancelled',
      statusHistory: [
        { from: null, to: 'awaiting_payment_choice', at: new Date(Date.now() - 3600000 * 120), actor: coordinatorSnapshot },
        { from: 'awaiting_payment_choice', to: 'deferred', at: new Date(Date.now() - 3600000 * 110), actor: studentSnapshot },
        { from: 'deferred', to: 'deferred_cancelled', at: new Date(Date.now() - 3600000 * 90), actor: coordinatorSnapshot, note: 'Cancelled upon course drop' },
      ],
    });

    const defRef2 = await getNextReference('DEF');
    await DeferredCharge.create({
      reference: defRef2,
      financialRecord: finRecord4._id,
      student: student._id,
      amount: total4,
      installmentLabel: 'Fall 2025 Tuition Installment #1',
      status: 'cancelled',
      cancelled: {
        at: new Date(Date.now() - 3600000 * 90),
        by: coordinatorSnapshot,
        reason: 'Student dropped extra course before deadline',
      },
    });
    console.log(`  [4] Seeded Record 4 (Req 92/97): ${finRecord4.reference} (Deferred Cancelled, Ref: ${defRef2})`);
  }

  console.log('\nSeeding complete! You can now log into the UI as an advising student to test Reqs 88, 90, 92, and 97.');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('Seed error:', err);
  process.exit(1);
});
