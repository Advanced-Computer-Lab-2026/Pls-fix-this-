// Tools: the advising student's academic record, graduation plan and scheduling preferences
// (advising students only). The academic-records module takes the university student ID; it comes
// from the student's own profile, never from the model.
import { getAcademicHistory, getTranscript, listAttendedYears } from '../../academic-records/academic-records.service.js';
import { isAcademicYear } from '../../academic-records/academic-records.rules.js';
import { getMyAcceptedPlan } from '../../graduation_plans/graduation_plans.service.js';
import { getMyPreferences } from '../../schedule-preferences/schedule-preferences.service.js';
import { NO_INPUT } from './common.js';
import { currentTerm } from './terms.tools.js';

export const academicTools = [
  {
    name: 'get_academic_history',
    description:
      "The advising student's academic history: cumulative GPA (German scale: lower is better), completed credit hours, completed courses with grades, failed courses, current courses, and remaining courses with credit hours, prerequisites and offering season. Use it for 'what is my GPA', 'which courses are left', 'did I pass X', 'what did I fail'.",
    schema: NO_INPUT,
    maxItems: 80,
    run: ({ user, profile }) => getAcademicHistory(user, profile.studentId),
  },
  {
    name: 'get_transcript',
    description:
      "The transcript of one academic year the student attended: Winter, Spring and Summer results with first and second makeup attempts, and the year's GPA. Input: academicYear like '2024/2025'; leave it out for the latest attended year. The answer also lists every attended year.",
    schema: {
      type: 'object',
      properties: { academicYear: { type: 'string', description: "An academic year like '2024/2025'" } },
      additionalProperties: false,
    },
    maxItems: 40,
    async run({ user, profile }, { academicYear } = {}) {
      const years = await listAttendedYears(user, profile.studentId);
      if (!years.length) return { attendedYears: [], note: 'No academic record yet' };
      if (academicYear && !isAcademicYear(academicYear)) {
        return { error: `"${academicYear}" is not an academic year like 2024/2025`, attendedYears: years };
      }
      // sortAcademicYears puts the latest last
      return getTranscript(user, profile.studentId, academicYear ?? years.at(-1));
    },
  },
  {
    name: 'get_graduation_plan',
    description:
      "The advising student's graduation plan accepted by the coordinator: the remaining courses placed in each coming term. Nothing appears until the coordinator accepts a plan.",
    schema: NO_INPUT,
    async run({ user }) {
      const plan = await getMyAcceptedPlan(user);
      return plan ?? { plan: null, note: 'No accepted graduation plan yet' };
    },
  },
  {
    name: 'get_my_preferences',
    description:
      "The scheduling preferences the advising student submitted for the current term (preferred and avoided days and times, preferred groups, days off, priorities, note) and whether they can still be changed (until the advising deadline).",
    schema: NO_INPUT,
    async run({ user }) {
      const term = await currentTerm();
      if (!term) return { error: 'There is no current or upcoming term' };
      return getMyPreferences(user, String(term._id));
    },
  },
];
