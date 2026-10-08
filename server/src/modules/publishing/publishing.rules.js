// Rules: pure business functions with no database access

// req 27 — the two publication states of a course offering
// same values as Team 3's CourseOffering.status enum
export const OFFERING_STATUSES = ['draft', 'published'];

// req 27 — "active or processed" schedules: every status a schedule can have
const BLOCKING_STATUSES = ['Draft', 'Ready for Student Review', 'Processed', 'Reopened'];

// req 27 — does this schedule stop its offering from being unpublished?
export const blocksUnpublish = (schedule) => BLOCKING_STATUSES.includes(schedule.status);
