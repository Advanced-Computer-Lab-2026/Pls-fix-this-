// Seed: mandatory-course removal requests (reqs 64-68) for the evaluation students, from several
// Advisors, on different dates and in every status. Each request is filed through the real service
// as the student's assigned Advisor, so it passes the same checks as one sent from the form; the
// decided ones and the dates are then set directly. Skips a course that already has a request.
// Youssef's CSEN 102 is left without a request, so the checklist Advisor (advisor@guc.edu.eg)
// can still show the Request removal button.
// Run from server/ after npm run seed:evaluation:  node seed/mandatory-removals.seed.js
// (or npm run seed:removals)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import MandatoryRemovalRequest from '../src/modules/mandatory-removals/mandatory-removals.model.js';
import { createRemovalRequest } from '../src/modules/mandatory-removals/mandatory-removals.service.js';

const COORDINATOR_EMAIL = 'coordinator@guc.edu.eg';
const DAY = 24 * 60 * 60 * 1000;

// daysAgo: when it was submitted; decision: { status, note, afterDays } for a decided request
const REQUESTS = [
  {
    studentId: '58-1003', courseCode: 'PHYS 101', reason: 'first_makeup', daysAgo: 2,
    details: 'Youssef failed the regular Physics exam and has not sat a makeup yet, so he is entitled to a first makeup instead of repeating the course.',
  },
  {
    studentId: '55-2041', courseCode: 'CSEN 403', reason: 'over_157_hours', daysAgo: 5,
    details: 'Mariam has completed more than 157 credit hours, so this course can be deferred to a later term.',
  },
  {
    studentId: '58-1002', courseCode: 'MATH 203', reason: 'second_makeup', daysAgo: 12,
    details: 'Nour failed the first makeup, and MATH 203 is her only failed course, so she is entitled to a second makeup.',
    decision: { status: 'Approved', afterDays: 2, note: 'Approved: the student is entitled to a second makeup.' },
  },
  {
    studentId: '52-0961', courseCode: 'CSEN 702', reason: 'first_makeup', daysAgo: 20,
    details: 'Mohamed failed the regular exam of Microprocessors and would like to sit the first makeup.',
    decision: { status: 'Rejected', afterDays: 3, note: 'Rejected: the first makeup for this course has already been scheduled and missed.' },
  },
];

const asActor = (user) => ({ id: String(user._id), name: user.fullName, email: user.gucEmail, role: user.role });

async function seed() {
  await connectDB();
  const coordinator = await User.findOne({ gucEmail: COORDINATOR_EMAIL }).lean();
  if (!coordinator) throw new Error(`${COORDINATOR_EMAIL} is missing: run npm run seed:evaluation first.`);

  for (const { decision, daysAgo, ...body } of REQUESTS) {
    const label = `${body.studentId} ${body.courseCode}`;
    const student = await User.findOne({ studentId: body.studentId }).populate('advisorId').lean();
    if (!student?.advisorId) {
      console.log(`skipped  ${label}: student or assigned advisor not found`);
      continue;
    }
    if (await MandatoryRemovalRequest.exists({ student: student._id, courseCode: body.courseCode })) {
      console.log(`exists   ${label}`);
      continue;
    }

    let request;
    try {
      request = await createRemovalRequest(asActor(student.advisorId), body);
    } catch (err) {
      console.log(`skipped  ${label}: ${err.message}`);
      continue;
    }

    // Dates are not editable through Mongoose (createdAt is immutable), so they are set directly
    const submittedAt = new Date(Date.now() - daysAgo * DAY);
    const changes = { createdAt: submittedAt, updatedAt: submittedAt };
    if (decision) {
      const decidedAt = new Date(submittedAt.getTime() + decision.afterDays * DAY);
      Object.assign(changes, {
        status: decision.status,
        responseNote: decision.note,
        decidedBy: { userId: coordinator._id, name: coordinator.fullName, email: coordinator.gucEmail, role: 'coordinator' },
        decidedAt,
        updatedAt: decidedAt,
      });
    }
    await MandatoryRemovalRequest.collection.updateOne({ _id: new mongoose.Types.ObjectId(request.id) }, { $set: changes });
    console.log(`created  ${label}  ${body.reason}  ${decision?.status ?? 'Pending'}  by ${student.advisorId.fullName}`);
  }
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
