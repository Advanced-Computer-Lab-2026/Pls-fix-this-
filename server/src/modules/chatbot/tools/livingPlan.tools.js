// Tools: the advising student's Living plan (plan_recovery module), for "I failed a course, what
// now?" and "will I still graduate on time?". The plan_recovery engine works out every path; these
// tools only read it, through that module's service. Each result has two parts:
//   - for the model, a short view (livingPlanForModel) to explain and recommend from;
//   - for the widget, the whole response as a card, drawn with the Living plan page's own parts,
//     where the student picks options, tries "what if" and saves the path themselves (the card calls
//     /api/plan-recovery/mine*, never the assistant).
// With explain: true (the student already has the card and asks why, e.g. "Explain these picks" or
// "Ask why"), the model gets the same view and no new card is attached: the answer is words only.
import { getMyRecovery, previewMyRecovery, whatIfMyRecovery } from '../../plan_recovery/plan_recovery.service.js';
import { choicesSchema, whatIfSchema } from '../../plan_recovery/plan_recovery.validation.js';
import { PLAN_SEASONS } from '../../graduation_plans/graduation_plans.rules.js';
import { livingPlanForModel } from '../chatbot.rules.js';
import { withCard } from './common.js';

const COURSE_CODE = { type: 'string', description: "A course code like 'CSEN 702'" };

// The input checked again with the Living plan's own schemas (the model may send anything)
function checked(schema, input) {
  const { value, error } = schema.validate(input, { abortEarly: false, stripUnknown: true });
  return error ? { error: error.details.map((detail) => detail.message).join(', ') } : { value };
}

const card = (variant, recovery, extra = {}) => ({ type: 'livingPlan', variant, recovery, ...extra });

const EXPLAIN = {
  type: 'boolean',
  description:
    'true when the student only asks you to explain or compare picks they already see on their Living plan card ("Explain these picks", "Why is X placed in Y?"): no new card is shown, your words are the answer.',
};

// The model's view, with the card for the widget unless the student only asked for an explanation
const answer = (recovery, cardToShow, explain) => {
  const forModel = livingPlanForModel(recovery);
  return explain ? forModel : withCard(forModel, cardToShow);
};

export const livingPlanTools = [
  {
    name: 'get_living_plan',
    description:
      "The advising student's Living plan: their accepted graduation plan compared with what really happened. If a planned course was failed, not taken (dropped) or is blocked by one of those, it lists each affected course with every place it can go instead (next semester, a Summer round, with the bachelor, an extra semester), which one is recommended and why, and when the student would graduate. Use it whenever the student failed, dropped or didn't take a course, or asks if they will still graduate on time or what to do now. The student sees the full path as a card under your answer.",
    schema: { type: 'object', properties: { explain: EXPLAIN }, additionalProperties: false },
    async run({ user }, input = {}) {
      const recovery = await getMyRecovery(user);
      if (!recovery) return livingPlanForModel(recovery);
      return answer(recovery, card('current', recovery), input.explain === true);
    },
  },
  {
    name: 'what_if_living_plan',
    description:
      "\"What if I fail this?\": the student's path if 1 to 3 courses of their plan for the running term were failed. Nothing is saved and nobody is told. Only the running term's courses of the plan that are not passed can be tried. Input: courseCodes like ['CSEN 702'].",
    schema: {
      type: 'object',
      properties: { courseCodes: { type: 'array', items: COURSE_CODE, minItems: 1, maxItems: 3 } },
      required: ['courseCodes'],
      additionalProperties: false,
    },
    async run({ user }, input = {}) {
      const { value, error } = checked(whatIfSchema, input);
      if (error) return { error };
      const [result, baseline] = await Promise.all([whatIfMyRecovery(user, value), getMyRecovery(user)]);
      return withCard(livingPlanForModel(result), card('whatIf', result, { baseline, picked: value.courseCodes }));
    },
  },
  {
    name: 'preview_living_plan_path',
    description:
      "The student's Living plan with other picks: for one or more affected courses, the option to use instead of the current one (copy academicYear and season from that course's options in get_living_plan). Courses left out keep their current pick. Nothing is saved: the card under your answer lets the student save this path themselves. Use it when the student asks about another option, e.g. \"what if I take it in the summer instead?\".",
    schema: {
      type: 'object',
      properties: {
        choices: {
          type: 'array',
          minItems: 1,
          maxItems: 10,
          items: {
            type: 'object',
            properties: {
              courseCode: COURSE_CODE,
              academicYear: { type: 'string', description: "Like '2026/2027'" },
              season: { type: 'string', enum: PLAN_SEASONS },
            },
            required: ['courseCode', 'academicYear', 'season'],
            additionalProperties: false,
          },
        },
        explain: EXPLAIN,
      },
      required: ['choices'],
      additionalProperties: false,
    },
    async run({ user }, input = {}) {
      const { explain, ...choices } = input;
      const { value, error } = checked(choicesSchema, choices);
      if (error) return { error };
      // The courses the model left out keep the student's current picks
      const current = await getMyRecovery(user);
      if (!current) return livingPlanForModel(null);
      const given = new Set(value.choices.map((choice) => choice.courseCode));
      const kept = current.issues
        .filter((issue) => issue.chosen && issue.selected && !given.has(issue.courseCode))
        .map((issue) => ({ courseCode: issue.courseCode, academicYear: issue.selected.academicYear, season: issue.selected.season }));
      const recovery = await previewMyRecovery(user, { choices: [...kept, ...value.choices] });
      return answer(recovery, card('preview', recovery), explain === true);
    },
  },
];
