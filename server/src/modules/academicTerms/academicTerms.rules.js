// Rules: pure academic-term rules, no database access

// Summer has two separate rounds: Round 1 in July, Round 2 in August.
// Other features (e.g. courses' offering season) import this list from here.
export const SEASONS = ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'];

// Which term date each deadline-guarded action is blocked after
export const DEADLINE_FIELDS = {
  registration: 'registrationEndDate',
  advising: 'advisingDeadline',
  swap: 'swapDeadline',
};

// "2026/2027": the second year must follow the first
export function validateAcademicYear(academicYear) {
  const [first, second] = academicYear.split('/').map(Number);
  return second === first + 1 ? [] : ['academicYear must be two consecutive years, e.g. 2026/2027'];
}

// Checks the dates are in a sensible order; returns a list of error messages (empty = valid)
export function validateTermDates(d) {
  const t = (key) => new Date(d[key]).getTime();
  const errors = [];

  if (!(t('startDate') < t('endDate'))) errors.push('startDate must be before endDate');
  if (!(t('teachingStartDate') < t('teachingEndDate'))) errors.push('teachingStartDate must be before teachingEndDate');
  if (!(t('startDate') <= t('teachingStartDate') && t('teachingEndDate') <= t('endDate'))) {
    errors.push('teaching period must be within the term');
  }
  if (!(t('registrationStartDate') < t('registrationEndDate'))) {
    errors.push('registrationStartDate must be before registrationEndDate');
  }
  if (!(t('registrationEndDate') <= t('endDate'))) errors.push('registrationEndDate must not be after endDate');
  if (!(t('advisingDeadline') <= t('teachingEndDate'))) errors.push('advisingDeadline must not be after teachingEndDate');
  if (!(t('swapDeadline') <= t('teachingEndDate'))) errors.push('swapDeadline must not be after teachingEndDate');

  return errors;
}

const DAY = 24 * 60 * 60 * 1000;
const SUMMER_ROUND_MONTH = { 'Summer Round 1': 6, 'Summer Round 2': 7 }; // 0-based: July, August
const SUMMER_MIN_DAYS = 21; // a summer round is usually 4 weeks; allow 3 to 5
const SUMMER_MAX_DAYS = 35;

export function isSummer(season) {
  return season in SUMMER_ROUND_MONTH;
}

// Checks the term fits its season: right calendar year, and summer rounds in their month and ~4 weeks long
export function validateSeasonDates(term) {
  const errors = [];
  const start = new Date(term.startDate);
  const [firstYear, secondYear] = term.academicYear.split('/').map(Number);

  // Winter starts in the first year of the academic year; Spring and Summer in the second
  const expectedYear = term.season === 'Winter' ? firstYear : secondYear;
  if (start.getUTCFullYear() !== expectedYear) {
    errors.push(`${term.season} ${term.academicYear} must start in ${expectedYear}`);
  }

  if (isSummer(term.season)) {
    const month = SUMMER_ROUND_MONTH[term.season];
    if (start.getUTCMonth() !== month) {
      const monthName = month === 6 ? 'July' : 'August';
      errors.push(`${term.season} must start in ${monthName}`);
    }
    const days = (new Date(term.endDate) - start) / DAY;
    if (days < SUMMER_MIN_DAYS || days > SUMMER_MAX_DAYS) {
      errors.push(`a summer round must last between ${SUMMER_MIN_DAYS / 7} and ${SUMMER_MAX_DAYS / 7} weeks`);
    }
  }

  return errors;
}

// True while an action of this type ('registration' | 'advising' | 'swap') is still allowed
export function isBeforeDeadline(term, type, now = new Date()) {
  const field = DEADLINE_FIELDS[type];
  if (!field) throw new Error(`Unknown deadline type: ${type}`);
  return now.getTime() <= new Date(term[field]).getTime();
}

// Where the term is right now: upcoming | registration | ongoing | ended
export function getTermPhase(term, now = new Date()) {
  const n = now.getTime();
  const at = (key) => new Date(term[key]).getTime();
  if (n > at('endDate')) return 'ended';
  if (n >= at('registrationStartDate') && n <= at('registrationEndDate')) return 'registration';
  if (n >= at('startDate')) return 'ongoing';
  return 'upcoming';
}
