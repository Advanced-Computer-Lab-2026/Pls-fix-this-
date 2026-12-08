// Tools: requests about the advising student (advising students only)
import { listMySlotChangeRequests } from '../../slot-changes/slot-changes.service.js';
import { listMyRequests as listMyExtraHoursRequests } from '../../extra-hours/extra-hours.service.js';
import { listMyRequests as listMyExitExamRequests } from '../../exit-exams/exit-exams.service.js';
import { NO_INPUT, settle } from './common.js';

export const requestsTools = [
  {
    name: 'get_my_slot_changes',
    description:
      "The advising student's slot-change requests (asking the advisor for a different lecture, tutorial or lab): course, class, the student's note, status (Pending, Approved, Rejected, Withdrawn) and the advisor's or coordinator's response, including the replacement slot when approved.",
    schema: NO_INPUT,
    run: ({ user }) => listMySlotChangeRequests(user),
  },
  {
    name: 'get_my_requests',
    description:
      "The extra-hours and exit-exam requests the advisor submitted for the student: courses, hours, cost in EGP (extra hours), status, and the coordinator's decision and note. Use it for 'was my extra-hours request approved', 'why was my exit exam rejected'. For paying an approved bill use get_payment_requests.",
    schema: NO_INPUT,
    async run({ user }) {
      const [extraHours, exitExams] = await Promise.all([
        settle(listMyExtraHoursRequests(user), 'extra-hours requests'),
        settle(listMyExitExamRequests(user), 'exit-exam requests'),
      ]);
      return { extraHours, exitExams };
    },
  },
];
