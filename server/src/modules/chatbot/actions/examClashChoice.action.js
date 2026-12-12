// Action: the student's choice of how to sit their clashing exams, through the exams module's
// service. prepare checks the case can still be chosen for and the option is valid (the service's
// own checks run again on confirm); execute saves the choice: arranged at once, or back-to-back
// waiting for the coordinator, with the service's notifications and email.
import { chooseOption, getCase } from '../../exams/exams.service.js';
import { AppError, ConflictError } from '../../../core/errors/AppError.js';

const examOf = ({ courseCode, courseName, date, startTime, endTime }) => ({ courseCode, courseName, date, startTime, endTime });

// Why a case can't be chosen for any more, in the service's words
function notChoosable(clash) {
  if (clash.status !== 'Open') return new ConflictError('A choice was already made for this clash');
  return new ConflictError(`The deadline to choose (${clash.deadline}) has passed. Please contact the coordinator`);
}

export const examClashChoiceAction = {
  kind: 'examClashChoice',

  // input: { caseId, planId, note? } (found by the tool from the course codes) -> { input, details }
  async prepare(user, input, now) {
    const clash = await getCase(user, input.caseId, now);
    if (!clash.canChoose) throw notChoosable(clash);
    const plan = clash.plans.find((p) => p.id === input.planId);
    if (!plan) throw new AppError(400, 'Choose one of the offered options');
    if (!plan.valid) throw new ConflictError(plan.blockers.join('. '), plan.blockers);
    return {
      input,
      details: {
        kind: clash.kind,
        exams: clash.exams.map(examOf),
        summary: plan.summary,
        needsApproval: plan.needsApproval,
        warnings: plan.warnings ?? [],
        deadline: clash.deadline,
        ...(input.note ? { note: input.note } : {}),
      },
    };
  },

  withEdits: ({ input, details }) => ({ input, details }),

  async execute(user, input, now) {
    const clash = await chooseOption(user, input.caseId, { planId: input.planId, note: input.note }, now);
    return { result: { status: clash.status, summary: clash.choice?.summary ?? null } };
  },
};
