// Rules: pure probation-warning checks (req 118). Plain input in, answer out; no database, no HTTP.
import {
  computeGpa, latestAttemptPerCourse, compareAttempts, SEASONS,
} from '../academic-records/academic-records.rules.js';

// Req 59 (Team 5): on the GUC scale (0.7 best, 5.0 fail) a cumulative GPA of 3.70 or above is probation
export const PROBATION_GPA = 3.7;
// Probation semesters in a row that trigger the warning
export const WARNING_AFTER_SEMESTERS = 2;
// The semesters a student is on or off probation for. Summer rounds are not semesters,
// but their grades count in the cumulative GPA of the next semester.
export const MAIN_SEASONS = ['Winter', 'Spring'];

export const isProbationGpa = (gpa) => gpa != null && gpa >= PROBATION_GPA;

export const semesterName = ({ season, academicYear }) => `${season} ${academicYear}`;

const yearStart = (academicYear) => Number(String(academicYear).slice(0, 4));

// True when the entry's term is the semester itself or comes before it
// (every attempt of that term counts, including its makeups)
const takenBy = (entry, semester) =>
  compareAttempts({ ...entry, attempt: undefined }, { ...semester, attempt: undefined }) <= 0;

// The student's standing at the end of every Winter and Spring semester in the record, oldest first:
// [{ academicYear, season, name: 'Winter 2025/2026', gpa, probation }]. The GPA is cumulative:
// every course taken up to the end of that semester, counting each course's latest attempt.
//   entries: academic-record entries [{ courseCode, creditHours, academicYear, season, attempt, grade }]
export function semesterStandings(entries) {
  const semesters = new Map();
  for (const { academicYear, season } of entries) {
    if (MAIN_SEASONS.includes(season)) semesters.set(`${academicYear}|${season}`, { academicYear, season });
  }
  const ordered = [...semesters.values()].sort(
    (a, b) => yearStart(a.academicYear) - yearStart(b.academicYear) || SEASONS.indexOf(a.season) - SEASONS.indexOf(b.season)
  );
  return ordered.map((semester) => {
    const gpa = computeGpa(latestAttemptPerCourse(entries.filter((entry) => takenBy(entry, semester))));
    return { ...semester, name: semesterName(semester), gpa, probation: isProbationGpa(gpa) };
  });
}

// The probation semesters at the end of the list, in a row (oldest first). [] when the latest is not probation.
export function currentProbationStreak(standings) {
  const streak = [];
  for (let i = standings.length - 1; i >= 0 && standings[i].probation; i -= 1) streak.unshift(standings[i]);
  return streak;
}

// Req 118: the warning a student must get now, or null.
// One warning per probation streak, sent once the streak reaches two semesters; the streak is
// named by its first semester, so a student who leaves probation and falls back is warned again.
//   warnedStreaks: the streak names (first semester) the student was already warned about
export function warningDue(standings, warnedStreaks = []) {
  const streak = currentProbationStreak(standings);
  if (streak.length < WARNING_AFTER_SEMESTERS) return null;
  const streakStart = streak[0].name;
  if (warnedStreaks.includes(streakStart)) return null;
  const latest = streak[streak.length - 1];
  return { streakStart, semester: latest.name, semesters: streak.map((s) => s.name), gpa: latest.gpa };
}

// --- The email --------------------------------------------------------------------------------

const BRAND = 'Advisely';

// Names come from the database, so they are escaped before going into HTML
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Req 118: { subject, text, html } for the warning
export function probationWarningEmail({ fullName, semesters, gpa }) {
  const greeting = `Dear ${fullName || 'student'},`;
  const fact = `Our records show that you have been on academic probation for ${semesters.length} consecutive semesters (${semesters.join(' and ')}). Your cumulative GPA is ${Number(gpa).toFixed(2)}; a GPA of ${PROBATION_GPA.toFixed(2)} or above on the GUC scale means probation.`;
  const warning = 'If you do not leave probation in the following semester, you may be exposed to termination from the university.';
  const advice = 'Please contact your academic advisor as soon as possible to plan your next semester.';

  const paragraph = (text, style = '') =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:24px;${style}">${escapeHtml(text)}</p>`;

  return {
    subject: 'Academic probation warning: two consecutive semesters',
    text: `${greeting}\n\n${fact}\n\n${warning}\n\n${advice}\n\nSincerely,\nPls-fix-this- team\n`,
    html: `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:8px;">
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 24px;font-size:20px;font-weight:bold;">${BRAND}</p>
                ${paragraph(greeting)}
                ${paragraph(fact)}
                ${paragraph(warning, 'font-weight:bold;color:#9b1c1c;')}
                ${paragraph(advice)}
                <p style="margin:0;font-size:14px;line-height:22px;color:#52606d;">Sincerely,<br/><strong>Pls-fix-this- team</strong></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`,
  };
}
