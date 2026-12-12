// Tool: the semester at a glance (planner module), for every student. How busy each week of the
// current term is: official items (weekly classes, published exams) and the student's own Google
// Calendar events (quizzes, deadlines, projects), each counted once. The card under the answer draws
// it as a weekly bar chart; the model gets the same weeks, shorter.
import { getSemesterLoad } from '../../planner/planner.service.js';
import { semesterLoadForModel } from '../../planner/planner.rules.js';
import { withCard } from './common.js';

export const plannerTools = [
  {
    name: 'get_semester_load',
    description:
      "How busy each week of the current term is for the student, as points: official items (their weekly classes, counted once, and their published midterms and finals) plus their own Google Calendar events (quizzes, deadlines, projects, presentations, with their real start and end times). Each week has a level: light, moderate, high or peak. Also the current week and the busiest week (peakWeek). Use it for \"show me my semester\", \"which week is the busiest?\", \"show my week\", and after a quiz or deadline is added. A bar chart of the weeks appears under your answer: don't list every week yourself. For a question about one week (\"what should I focus on in week 10?\", \"how does week 6 look?\"), give week: only that week comes back, and no chart, since the student already has it.",
    schema: {
      type: 'object',
      properties: {
        week: { type: 'integer', minimum: 1, description: 'One week of the term (1, 2, ...): only that week, without a new chart' },
      },
      additionalProperties: false,
    },
    maxItems: 30,
    async run({ user }, input = {}) {
      const load = await getSemesterLoad(user);
      const forModel = semesterLoadForModel(load);
      if (input.week === undefined) return withCard(forModel, { type: 'semesterLoad', load });
      const week = forModel.weeks.find((w) => w.week === Number(input.week));
      if (!week) return { error: `This term has weeks 1 to ${forModel.weeks.length}` };
      const { weeks, ...rest } = forModel;
      return { ...rest, week };
    },
  },
];
