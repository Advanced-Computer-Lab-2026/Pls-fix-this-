# Schedules module (Team 4)

What exists in `server/src/modules/schedules/`, what each piece does, and what you can call from it.
The module owns standard schedule templates and every student-facing schedule view.

## Status by requirement

| Req | What | Status |
|---|---|---|
| 27 | Publish / unpublish an offering | Done, in the separate `publishing` module |
| 28 | Create a standard schedule template | Done |
| 29 | Update a standard schedule template | Done |
| 30 | Assign normal students to a group | Done |
| 31 | View a student's weekly schedule | Done |
| 32 | View registered courses and credit hours | Done |
| 33 | View one registered course's slots | Done |
| 34 | View eligible swap destination groups | Done |
| 49 | Download the processed schedule as PDF | Done |

## How a template is stored

A study group such as **L1/T3** has two levels. Neither level creates slots: both only link to
slots that the course offerings module (Team 3) already created.

| Collection | Holds |
|---|---|
| `LectureGroup` | `termId`, `major`, `semester`, `lectureGroupNum`. Unique per term + major + semester + number. |
| `LectureGroupSlot` | One row per lecture slot in a lecture group (`lectureGroupId`, `slotId`). |
| `TutorialGroup` | `lectureGroupId`, `tutorialNum`, `status` (`Draft` or `Published`). Unique per lecture group + number. |
| `TutorialGroupSlot` | One row per tutorial or lab slot in a tutorial group (`tutorialGroupId`, `slotId`). |
| `Schedule` | One per student per term: `student`, `termId`, `studentType`, `tutorialGroupId` (normal students), `status`, `version`, `processedAt`. |
| `ScheduleSlot` | One row per slot in a student's schedule (`scheduleId`, `slotId`). |

A study group's full week = its lecture group's slots + its tutorial group's slots.

Schedule statuses: `Draft`, `Ready for Student Review`, `Processed`, `Reopened`. The student list
module (Team 2) reads these field names and values, so change them together with that team.

## Endpoints

All paths are under `/api`. Every endpoint needs `Authorization: Bearer <accessToken>`.
Errors always have the shape `{ "message": "..." }`.

### Templates (req 28)

#### `GET /slots/available` — coordinator

The slots a template may use: slots of **published** offerings that list the major and semester
in their eligible groups.

Query: `termId` (required), `major` (`CSEN` or `DMET`, required), `semester` (1–10, required),
`type` (`Lecture`, `Tutorial` or `Lab`, optional).

```json
{
  "slots": [
    {
      "slotId": "…", "courseCode": "CSEN 102", "courseName": "…",
      "type": "Lab", "groupNumber": 1, "lectureGroup": 1,
      "day": "Tue", "startTime": "10:15", "endTime": "11:45",
      "room": "C7.203", "instructor": null,
      "maxCapacity": 25, "remainingCapacity": 25
    }
  ]
}
```

`lectureGroup` is set on tutorials and labs only: the group number of the lecture they belong to.

#### `POST /lecture-groups` — coordinator

```json
{ "termId": "…", "major": "CSEN", "semester": 1, "lectureGroupNum": 1, "slotIds": ["…", "…"] }
```

Returns `201 { "lectureGroup": { lectureGroupId, termId, major, semester, lectureGroupNum, slots } }`.

#### `POST /tutorial-groups` — coordinator

```json
{ "lectureGroupId": "…", "tutorialNum": 1, "slotIds": ["…", "…"] }
```

Returns `201 { "tutorialGroup": { tutorialGroupId, lectureGroupId, group, lectureGroupNum, tutorialNum, status, slots } }`.
`group` is the label, e.g. `"L1/T1"`. A new tutorial group is always `Draft`.

#### What both creates check

Nothing is saved when a check fails.

| Status | Reason |
|---|---|
| 404 | The term, or the parent lecture group, does not exist |
| 409 | The group number is already used |
| 400 | A slot id is unknown |
| 400 | Wrong slot type: a lecture group takes lectures only, a tutorial group tutorials and labs only |
| 400 | A slot's offering is not published, is in another term, or is not open to that major + semester |
| 400 | A course has two groups of the same type (e.g. Lecture 1 and Lecture 2) |
| 400 | A group that meets several times a week is missing one of its meetings |
| 400 | Tutorial groups: the course has no lecture in the parent lecture group |
| 400 | Tutorial groups: the tutorial or lab belongs to a different lecture group of its course |
| 409 | Two slots overlap (for a tutorial group, also against the parent's lectures) |

### Viewing and updating templates (req 29)

#### `GET /lecture-groups` — coordinator, administrator

Query: `termId` (required), `major`, `semester` (optional filters).

Returns `{ termId, lectureGroups }`. Each lecture group has `lectureGroupId`, `major`, `semester`,
`lectureGroupNum`, its lecture `slots`, and `tutorialGroups`: each with `tutorialGroupId`, `group`,
`tutorialNum`, `status`, `studentCount` and its own tutorial and lab `slots`.

#### `PATCH /lecture-groups/:id` — coordinator

Body, at least one of: `lectureGroupNum`, `slotIds`. Term, major and semester cannot change.

#### `PATCH /tutorial-groups/:id` — coordinator

Body, at least one of: `tutorialNum`, `slotIds`, `status` (`Draft` or `Published`). The parent
lecture group cannot change.

Both return the updated group in the same shape as create, plus `studentsUpdated`.

- `slotIds` **replaces** the group's slot list. It goes through the same checks as create.
- **Students follow the template.** When slots change, every student assigned to the group (for a
  lecture group: every student in the tutorial groups under it) loses the removed slots and their
  seats, and gets the added slots and a seat in each. This happens in the same transaction as the
  template change, so if anything fails nothing is changed.

| Status | Reason |
|---|---|
| 404 | The group does not exist |
| 409 | The new number is already used |
| 400 / 409 | Any of the create checks fails for the new slot list |
| 409 | Lecture group: a tutorial group under it would no longer fit the new lectures |
| 409 | An added slot has fewer free seats than there are assigned students |
| 400 | `Published`: a course in the template is missing a part it has hours for (e.g. its lab) |
| 409 | `Draft`: students are assigned to the group |

Adding a lecture for a new course does not require the tutorial groups under it to have that
course's tutorial yet; add it to each tutorial group afterwards.

### Free time and moving a slot

#### `GET /template-groups/free-periods` — coordinator, administrator

Query: `termId` (required), `major`, `semester` (optional filters).

```json
{
  "termId": "…",
  "lectureGroups": [
    {
      "lectureGroupId": "…", "major": "CSEN", "semester": 1, "lectureGroupNum": 1,
      "freePeriods": [{ "day": "Sat", "startTime": "10:15", "endTime": "11:45" }],
      "tutorialGroups": [
        { "tutorialGroupId": "…", "group": "L1/T1", "tutorialNum": 1, "status": "Draft", "freePeriods": [] }
      ]
    }
  ]
}
```

A tutorial group's free periods already exclude its parent's lectures.

#### `GET /slots/:id/move-options` — coordinator, administrator

Would moving this slot clash inside any template that uses it, and where could it go instead?

Query (optional, all three together): `day`, `startTime`, `endTime`.

```json
{
  "slot": { "slotId": "…", "courseCode": "MATH 103", "type": "Tutorial", "groupNumber": 1, "day": "Wed", "startTime": "08:30", "endTime": "10:00" },
  "usedBy": ["L1/T1"],
  "requested": { "day": "Tue", "startTime": "08:30", "endTime": "10:00" },
  "clashFree": false,
  "clashes": [{ "group": "L1/T1", "slots": [{ "courseCode": "CSEN 102", "type": "Tutorial" }] }],
  "freePeriods": [{ "day": "Thu", "startTime": "08:30", "endTime": "10:00" }]
}
```

- `usedBy`: a lecture counts for its lecture group and for every tutorial group under it.
- `clashFree` is `null` when no new time was sent.
- `freePeriods`: free in **every** template that uses the slot. The slot's own current time counts as free.

Limits: only student-timetable clashes inside templates are checked. Room and instructor clashes
are checked by the course offerings module. Hand-built schedules of advising students are not checked.

### Assigning students (req 30)

#### `POST /schedules/assign` — coordinator

```json
{ "termId": "…", "tutorialGroupId": "…", "studentIds": ["…", "…"] }
```

Each student gets a `Processed` schedule copied from the group's published template (the parent's
lectures plus the group's tutorials and labs) and a seat in every slot. A student who already has a
schedule that term is reassigned: slots and seats they no longer need are released. Groups under
the same lecture group share their lectures, so those seats are kept.

```json
{
  "termId": "…", "tutorialGroupId": "…", "group": "L1/T1",
  "students": [
    { "userId": "…", "studentId": "64-12345", "fullName": "…", "outcome": "assigned" }
  ]
}
```

`outcome` is `assigned`, `reassigned` or `unchanged` (already in the group). `studentId` is the
university id; `userId` is the account's database id.

All or nothing: when any check fails, nobody is assigned.

| Status | Reason |
|---|---|
| 404 | The tutorial group does not exist |
| 400 | The group belongs to another term |
| 409 | The group is still `Draft` |
| 409 | The template is no longer usable (an offering was unpublished, a meeting is missing, a course is incomplete, or slots clash); update it first |
| 400 | A student id is unknown or is not a student account |
| 400 | A student is not an active normal student of the group's major and semester |
| 409 | A student already has an advising schedule this term |
| 409 | A slot has fewer free seats than the students who need it |

### Student views (reqs 31–34)

| Endpoint | Role | Returns |
|---|---|---|
| `GET /schedules/me?termId=` | student | `{ schedule }` — own weekly schedule |
| `GET /students/:studentId/schedule?termId=` | advisor, coordinator, administrator | `{ schedule }` — any student's schedule |
| `GET /schedules/me/courses?termId=` | student | `{ termId, courses, totalCreditHours }` |
| `GET /schedules/me/courses/:courseCode?termId=` | student | `{ termId, course, slots }` |
| `GET /schedules/me/swap-groups` | student (normal) | `{ termId, currentGroup, groups }` |

`termId` is optional; without it the student's latest schedule is used.

`schedule` contains `scheduleId`, `studentId`, `termId`, `studentType`, `status`, `group` (e.g.
`"L1/T3"`, normal students only), `slots`, `week` (slots grouped by day `Sat`…`Thu`, sorted by start
time) and `daysOff`.

Who may see a schedule:

- Staff (advisor, coordinator, administrator): any schedule in any status.
- Normal student: only their own, and only when it is `Processed`.
- Advising student: only their own, when it is `Ready for Student Review` or `Processed`.
- A student's own hidden schedule gives 404; someone else's gives 403.

Swap groups: other **published** tutorial groups in the same term whose set of course codes is
exactly the student's (nothing extra, nothing missing), each with its full week and days off.

### Download as PDF (req 49)

#### `GET /schedules/me/pdf?termId=` — student

Sends the student's processed schedule as a PDF file (`schedule-<studentId>.pdf`): name, student id,
major, semester and group, a timetable by day (days without classes show "Day off"), the registered
courses with their credit hours, the total credit hours and the days off.

| Status | Reason |
|---|---|
| 404 | No schedule, or one the student may not see yet |
| 409 | The schedule is visible but not `Processed` yet (an advising student's review draft) |

Errors are sent as JSON; only a successful response is a PDF.

## Service functions (`schedules.service.js`)

Call these from other modules instead of importing the models.

| Function | Use |
|---|---|
| `findSchedulesUsingSlots(slotIds)` | The schedules (with `status`) that contain any of the slots. Used by req 27's unpublish check; also answers "is this slot in use?" for reqs 25 and 26. Does not look at templates. |
| `removeSlotsFromSchedules(slotIds, { session })` | Removes the slots from every `ScheduleSlot`, `LectureGroupSlot` and `TutorialGroupSlot`, inside the caller's transaction. Used by course offerings when a slot is deleted (req 26), e.g. an extra weekly meeting after a course's hours were reduced, or a slot still listed in a draft schedule. Releases no seats (the slot itself is deleted). Returns how many rows of each were removed. |
| `checkSlotMove(slotId, newTime?)` | Same result as `GET /slots/:id/move-options`. Call before changing a slot's time. |
| `listGroupFreePeriods({ termId, major, semester })` | Same result as `GET /template-groups/free-periods`. |
| `listAvailableSlots({ termId, major, semester, type })` | Slots a template may use. |
| `createLectureGroup(data, userId)` / `createTutorialGroup(data, userId)` | Req 28. Both save inside a database transaction. |
| `listTemplates({ termId, major, semester })` | Req 29. Every template with its slots and student counts. |
| `assignStudents({ termId, tutorialGroupId, studentIds }, userId)` | Req 30. Creates or moves the students' schedules and seats in one transaction. |
| `updateLectureGroup(id, changes, userId)` / `updateTutorialGroup(id, changes, userId)` | Req 29. Update the template and the schedules of its assigned students in one transaction. |
| `getMyProcessedSchedule(user, termId)` / `writeSchedulePdf(schedule, stream)` | Req 49. Load the processed schedule, then write it as a PDF with the shared `renderTablesPdf`. |
| `getScheduleView(studentId, termId, user)` | Req 31. `user` is `req.user`; applies the visibility rule. |
| `getMyCourses(user, termId)` / `getMyCourseDetails(user, courseCode, termId)` / `getMySwapGroups(user)` | Reqs 32, 33, 34. |

## Rules (`schedules.rules.js`)

Pure functions: no database, same input gives the same output.

**Timetable and clashes**

- `slotsClash(a, b)` — same day and overlapping times. Back-to-back is not a clash.
- `findClashes(slots)` — every clashing pair in a list.
- `clashesWith(time, slots)` — the slots overlapping one time.
- `PERIODS` — the five teaching periods of a day used to report free time.
- `freePeriods(slots)` — the periods of the week with nothing in them.
- `commonPeriods(lists)` — the periods present in every list.
- `buildWeek(slots)` — slots grouped by day, sorted by start time.
- `daysOff(slots)` — the days with no slot.

**Template checks (req 28)**

- `allOfType(slots, types)` with `LECTURE_GROUP_TYPES` / `TUTORIAL_GROUP_TYPES`.
- `templateBlocker(slot, { termId, major, semester })` — why a slot cannot be used, or `null`.
- `missingMeetings(chosen, candidates)` — meetings of the chosen groups that were left out.
- `duplicateGroups(slots)` — courses with more than one group of a type.
- `missingLectures(tutorialSlots, lectureSlots, coursesWithLectures)` — courses with no lecture in the parent.
- `wrongLectureGroup(tutorialSlots, lectureSlots)` — tutorials/labs tied to another lecture group.
- `slotLabel(slot)` — `"CSEN 102 Lecture 1 (Sat 08:30-10:00)"`, for messages.

**Template updates (req 29)**

- `missingComponents(slots)` — the parts of its courses a template lacks; must be empty to publish.
- `diffIds(currentIds, newIds)` — `{ added, removed }` when a slot list is replaced.

**Assigning students (req 30)**

- `assignBlocker(student, lectureGroup)` — why a student cannot join a group, or `null`.
- `remainingSeats(slot)`, `hasFreeSeat(slot)`.

**Views (reqs 31–34)**

- `canViewSchedule(viewer, schedule)` — the visibility rule above.
- `totalCreditHours(courses)`.
- `normalizeCourseCode(code)`, `slotsForCourse(slots, code)`, `sortCourseSlots(slots)`.
- `courseCodeSet(slots)`, `sameCourseSet(a, b)`.
- `groupLabel(lectureGroupNum, tutorialNum)` — `"L1/T8"`.
- `timetableRows(week)` — the rows of the printed timetable (req 49).

## What this module depends on

It never reads another module's collections. It calls:

| Module | Functions |
|---|---|
| `courseOfferings` (Team 3) | `findSlotsByIds`, `findSlots`, `findOfferings`, `reserveSeats`, `releaseSeats`. |
| `academicTerms` | `getTermById` |
| `users` | `findUserById`, `findStudents` |
| `shared/services/pdf.service.js` | `renderTablesPdf` |

Values that must match Team 3's models: slot types `Lecture` / `Tutorial` / `Lab`, days `Sat`…`Thu`,
majors `CSEN` / `DMET`, offering status `draft` / `published`.

## Known gaps

- A template can go stale: if a meeting is added to a group after the template was created, the
  template does not get it automatically. The coordinator must update the template (req 29), and
  req 30 should re-check completeness before assigning students.
- Updating a template releases seats through `releaseSeats`, which fails when a slot's
  `assignedCount` is already 0. Schedules created by `seed/schedules.seed.js` do not take seats, so
  templates with seeded students cannot have slots removed until those counts are set.

## Testing and test data

- `server/tests/scheduleTemplates.api.test.js` — API tests for reqs 28 and 29, free periods and move options.
  Run with `npm test` from `server/`. They need a MongoDB that supports transactions (Atlas, or a
  local replica set through `TEST_MONGO_URI`).
- `server/seed/createScheduleCollections.js` — creates the six collections and their indexes.
- `server/seed/schedules.seed.js <termId> [draft]` — sample templates and one normal student's schedule for reqs 31–34.
- `server/postman/schedule-views.postman_collection.json` — requests for the student views.
