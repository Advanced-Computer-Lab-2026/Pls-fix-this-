// Action: taking back a back-to-back request that waits for the coordinator, through the exams
// module's service. The student can then choose again before the deadline.
import { getCase, withdrawChoice } from '../../exams/exams.service.js';
import { ConflictError } from '../../../core/errors/AppError.js';

export const examClashWithdrawAction = {
  kind: 'examClashWithdraw',

  // input: { caseId } (found by the tool from the course codes) -> { input, details }
  async prepare(user, input, now) {
    const clash = await getCase(user, input.caseId, now);
    if (!clash.canWithdraw) throw new ConflictError('Only a back-to-back request waiting for approval can be withdrawn');
    return {
      input,
      details: {
        kind: clash.kind,
        exams: clash.exams.map(({ courseCode, courseName, date, startTime, endTime }) => ({ courseCode, courseName, date, startTime, endTime })),
        summary: clash.choice?.summary ?? '',
        deadline: clash.deadline,
      },
    };
  },

  withEdits: ({ input, details }) => ({ input, details }),

  async execute(user, input, now) {
    const clash = await withdrawChoice(user, input.caseId, now);
    return { result: { status: clash.status } };
  },
};
