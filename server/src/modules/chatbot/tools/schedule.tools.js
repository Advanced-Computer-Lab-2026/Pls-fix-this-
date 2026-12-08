// Tools: the student's weekly timetable and registered courses (both student types)
import { getMyCourseDetails, getMyCourses, getScheduleView } from '../../schedules/schedules.service.js';
import { code as courseCodeSchema } from '../../courses/courses.validation.js';
import { NO_INPUT } from './common.js';

export const scheduleTools = [
  {
    name: 'get_my_timetable',
    description:
      "The student's weekly timetable for the current term: every class with its course code and name, type (lecture, tutorial, lab), day, time, room and group, and the schedule's status. Use it for 'what do I have tomorrow/on Sunday', 'where is my lab', 'which day am I free', 'when is my first class'. An advising student's schedule is visible only from Ready for Student Review on.",
    schema: NO_INPUT,
    maxItems: 60,
    // The term is left to the schedules module, which picks the student's current schedule
    run: ({ user }) => getScheduleView(user.id, undefined, user),
  },
  {
    name: 'get_my_courses',
    description:
      "The courses the student is registered in this term, with each course's credit hours and the total credit hours. Use it for 'how many credit hours am I taking' or 'which courses am I taking'.",
    schema: NO_INPUT,
    maxItems: 40,
    run: ({ user }) => getMyCourses(user, undefined),
  },
  {
    name: 'get_course_details',
    description:
      "One registered course's lecture, tutorial and lab: days, times, rooms, groups and instructor when set. Input: the course code as the student wrote it (for example 'CSEN 701' or 'csen701').",
    schema: {
      type: 'object',
      properties: { courseCode: { type: 'string', description: "The course code, e.g. 'CSEN 701'" } },
      required: ['courseCode'],
      additionalProperties: false,
    },
    async run({ user }, { courseCode }) {
      // The same check and tidying as the courses module ("csen701" -> "CSEN 701")
      const { value, error } = courseCodeSchema.required().validate(courseCode);
      if (error) return { error: `"${courseCode}" is not a course code like CSEN 701` };
      return getMyCourseDetails(user, value, undefined);
    },
  },
];
