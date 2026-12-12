// The university rules the assistant must know, built from the constants the rest of the server
// enforces, so a changed rule changes the assistant too. Two outputs:
//   KB_VALUES       name -> value, for the knowledge base's {{NAME}} placeholders
//   rulesSummary()  a short text for the system prompt
// Nothing here is copied from the code: every number is imported.
import {
  STANDARD_ALLOWANCE,
  PROBATION_FACTOR,
  BACHELOR_LAST_SEMESTER,
  BACHELOR_MAX_FAILED,
  calcStandardAllowance,
  calcAllowance,
} from '../../advising/advising.rules.js';
import { MAX_TOTAL_HOURS, MAX_EXTRA_NOT_GRADUATING, PRICE_NEW, PRICE_REPEATED } from '../../extra-hours/extra-hours.rules.js';
import { PROBATION_GPA, WARNING_AFTER_SEMESTERS } from '../../probation-warnings/probation-warnings.rules.js';
import { GRADE_POINTS } from '../../academic-records/academic-records.rules.js';
import { BACHELOR_MAX_CORE, BACHELOR_MAX_HUMA } from '../../graduation_plans/graduation_plans.rules.js';
import { DEFERRAL_MIN_HOURS } from '../../mandatory-removals/mandatory-removals.rules.js';
import { MAX_NOTE_LENGTH as SLOT_CHANGE_NOTE_MAX } from '../../slot-changes/slot-changes.rules.js';
import { MAX_NOTE_LENGTH as PREFERENCE_NOTE_MAX } from '../../schedule-preferences/schedule-preferences.rules.js';
import { OTP_CODE, PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS } from '../../auth/auth.rules.js';
import { OTP_RESEND_COOLDOWN_SECONDS, otpConfig } from '../../../config/auth.js';
import { MAX_BOOKINGS_PER_DAY, MAX_DAYS_AHEAD, MAX_GROUP_SIZE, REMINDER_BEFORE_MINUTES } from '../../room-bookings/room-bookings.rules.js';
import { MAX_MESSAGE_LENGTH } from '../../conversations/conversations.rules.js';

const money = (amount) => amount.toLocaleString('en-US');
const twoDecimals = (value) => value.toFixed(2);
const oxfordList = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// "34 hours (semesters 3-4)" for every band of the standard allowance, highest semester last
const allowanceBands = () =>
  [...STANDARD_ALLOWANCE]
    .sort((a, b) => a.fromSemester - b.fromSemester)
    .map((band, index, bands) => {
      const next = bands[index + 1];
      const semesters = !next
        ? `semester ${band.fromSemester} onward`
        : next.fromSemester - band.fromSemester === 1
          ? `semester ${band.fromSemester}`
          : `semesters ${band.fromSemester}-${next.fromSemester - 1}`;
      return `${band.hours} hours in ${semesters}`;
    });

// The digits of the emailed code, from its pattern (/^[0-9]{6}$/ -> 6)
const otpLength = () => Number(/\{(\d+)\}/.exec(OTP_CODE.source)?.[1] ?? 6);

// Read when the index is built or a prompt is made, so OTP settings from the environment apply
export function kbValues() {
  return {
    ALLOWANCE_SEM_3_4: calcStandardAllowance(3),
    ALLOWANCE_SEM_5_6: calcStandardAllowance(5),
    ALLOWANCE_SEM_7: calcStandardAllowance(7),
    ALLOWANCE_SEM_8_PLUS: calcStandardAllowance(8),
    PROBATION_ALLOWANCE_SEM_3_4: calcAllowance(3, 'probation'),
    PROBATION_ALLOWANCE_SEM_5_6: calcAllowance(5, 'probation'),
    PROBATION_REDUCTION_PERCENT: Math.round((1 - PROBATION_FACTOR) * 100),
    MAX_TOTAL_HOURS,
    MAX_EXTRA_NOT_GRADUATING,
    PRICE_NEW: money(PRICE_NEW),
    PRICE_REPEATED: money(PRICE_REPEATED),
    PROBATION_GPA: twoDecimals(PROBATION_GPA),
    WARNING_AFTER_SEMESTERS,
    BEST_GRADE: GRADE_POINTS['A+'].toFixed(1),
    LOWEST_PASS: GRADE_POINTS.D.toFixed(1),
    FAIL_GRADE: GRADE_POINTS.F.toFixed(1),
    BACHELOR_LAST_SEMESTER,
    BACHELOR_MAX_FAILED,
    BACHELOR_MAX_CORE,
    BACHELOR_MAX_HUMA,
    DEFERRAL_MIN_HOURS,
    SLOT_CHANGE_NOTE_MAX,
    PREFERENCE_NOTE_MAX,
    OTP_LENGTH: otpLength(),
    OTP_TTL_MINUTES: otpConfig.ttlMinutes,
    OTP_MAX_ATTEMPTS: otpConfig.maxAttempts,
    OTP_RESEND_SECONDS: OTP_RESEND_COOLDOWN_SECONDS,
    PASSWORD_MIN_LENGTH,
    PASSWORD_RULES: oxfordList(PASSWORD_REQUIREMENTS.map((rule) => rule.name)),
    ROOM_DAYS_AHEAD: MAX_DAYS_AHEAD,
    ROOM_BOOKINGS_PER_DAY: MAX_BOOKINGS_PER_DAY,
    ROOM_GROUP_SIZE: MAX_GROUP_SIZE,
    ROOM_REMINDER_MINUTES: REMINDER_BEFORE_MINUTES,
    ADVISOR_MESSAGE_MAX: MAX_MESSAGE_LENGTH,
  };
}

// The rules every answer must respect, in a few lines for the system prompt. The knowledge base
// explains them in detail; this short list keeps the assistant from contradicting them.
export function rulesSummary() {
  const v = kbValues();
  return [
    `- GPA and grades use the German scale: ${v.BEST_GRADE} is the best grade, ${v.LOWEST_PASS} the lowest pass and ${v.FAIL_GRADE} a fail, so a LOWER GPA is BETTER. F and FF are failed grades; FA means failed because of absence.`,
    `- Academic probation: a cumulative GPA of ${v.PROBATION_GPA} or higher. After ${v.WARNING_AFTER_SEMESTERS} probation semesters in a row (Winter and Spring; summer rounds don't count) the student gets a warning email.`,
    `- Credit-hour allowance per term (advising students): ${oxfordList(allowanceBands())}; semesters 1 and 2 have none. On probation it is ${v.PROBATION_REDUCTION_PERCENT}% less, rounded up (for example ${v.ALLOWANCE_SEM_3_4} becomes ${v.PROBATION_ALLOWANCE_SEM_3_4}). Failed and unattended (mandatory) courses use the allowance first.`,
    `- No student may take more than ${v.MAX_TOTAL_HOURS} credit hours in a term.`,
    `- Extra credit hours (advising students only): only the advisor can request them and the coordinator decides; one pending request at a time; none on probation; at most ${v.MAX_EXTRA_NOT_GRADUATING} hours above the allowance, or up to ${v.MAX_TOTAL_HOURS} in total when graduating within a year or in the bachelor-project semester. Price per credit hour: EGP ${v.PRICE_NEW} for a new course, EGP ${v.PRICE_REPEATED} for a repeated one. The student pays now (wallet or card) or adds the amount to the next installment; the hours apply only after that choice.`,
    `- Exit exam: only when exactly one failed course remains (and the student is not taking it again this term). The advisor requests it; the coordinator decides.`,
    `- Mandatory courses (failed or unattended) can only be removed through the advisor's removal request, which the coordinator decides.`,
    `- Bachelor project: every non-English course of semesters 1-${v.BACHELOR_LAST_SEMESTER} passed except at most ${v.BACHELOR_MAX_FAILED} failed ones (an FA or a course never taken blocks it), and every English course passed. Alongside it at most ${v.BACHELOR_MAX_CORE} core and ${v.BACHELOR_MAX_HUMA} humanities courses, which count as extra hours.`,
    `- Group swaps are for normal students only: into a group with exactly the same courses, never their own group, one open request at a time, before the term's swap deadline (open requests expire then).`,
    `- Slot changes are for advising students only: while the schedule is "Ready for Student Review", before the advising deadline, one pending request per class. The advisor picks the replacement.`,
    `- Scheduling preferences (advising students): current term only, before the advising deadline; they help the advisor but are never guaranteed.`,
    `- Study rooms (every student): an empty room of buildings C and D for one slot of one day, at most ${v.ROOM_DAYS_AHEAD} days ahead, never on Fridays; at most ${v.ROOM_BOOKINGS_PER_DAY} bookings a day and one room per slot; a group of up to ${v.ROOM_GROUP_SIZE} students (the classmates by student ID), who all get a confirmation email. A class later scheduled in the room comes first and cancels the booking.`,
    `- Students cannot build or edit their schedule themselves. Advising students contact their advisor for that and for extra hours, removals or exit exams. Normal students have no advisor: they get their group's standard schedule and can change it only by a group swap.`,
  ].join('\n');
}
