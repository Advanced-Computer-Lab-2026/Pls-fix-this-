# API reference: courses, course offerings, publishing, schedules

Every endpoint of the four modules, with who may call it, what it takes, what it returns and the
rules it enforces. Written from the code in `server/src/modules/{courses,courseOfferings,publishing,schedules}`.

## Contents

1. [Conventions](#1-conventions)
2. [Courses](#2-courses) — `/api/courses`
3. [Course offerings](#3-course-offerings) — `/api/course-offerings`
4. [Publishing](#4-publishing) — `/api/offerings/:offeringId/status`
5. [Schedules](#5-schedules) — templates, assigning students, student views

## 1. Conventions

- **Base URL:** `/api`. All four modules need `Authorization: Bearer <accessToken>`.
- **Roles:** `student`, `advisor`, `coordinator`, `administrator` (lowercase). Students also have a
  `studentType`: `normal` or `advising`.
- **Errors** always look like `{ "message": "..." }`. When several rules are broken, the message
  lists them all, separated by commas.

| Status | Meaning |
|---|---|
| 400 | The input is malformed, or breaks a rule about the data itself |
| 401 | No token, or an invalid or expired one |
| 403 | Logged in, but the role may not do this |
| 404 | The thing named in the URL or body does not exist |
| 409 | The request is valid but conflicts with what already exists (duplicate, clash, in use) |

- **Warnings.** Several course offering endpoints answer with success plus a `warnings` array:
  things that are allowed but unusual. They never block the request.
- **Shared values**

| Value | Allowed |
|---|---|
| Majors | `CSEN`, `DMET` |
| Course types | `core`, `elective`, `huma` |
| Course seasons | `Winter`, `Spring`, `Summer` |
| Slot types | `Lecture`, `Tutorial`, `Lab` |
| Days | `Sat`, `Sun`, `Mon`, `Tue`, `Wed`, `Thu` |
| Teaching slots of a day | `08:15-09:45`, `10:00-11:30`, `11:45-13:15`, `13:45-15:15`, `15:45-17:15` |
| Offering status | `draft`, `published` |
| Template (tutorial group) status | `Draft`, `Published` |
| Schedule status | `Draft`, `Ready for Student Review`, `Processed`, `Reopened` |

- **Words used below**
  - **Slot:** one weekly meeting of a lecture, tutorial or lab group. A group that meets twice a week has two slots.
  - **Study group:** the students of one major and semester in a term. Within a term and semester, a
    tutorial/lab group number is unique across majors and means the same students in every course.
  - **Template / group timetable:** a lecture group plus a tutorial group under it (e.g. `L1/T3`),
    built by the Coordinator from existing slots.
  - **2 hours = 1 weekly meeting.** A course with 4 lecture hours normally has 2 lectures a week; odd hours round up.

---

## 2. Courses

The course catalogue (reqs 18–21 and 128).

| Method | Path | Role | Purpose |
|---|---|---|---|
| POST | `/courses` | administrator | Create a course |
| POST | `/courses/import` | administrator | Import courses from CSV text |
| GET | `/courses` | any logged-in user | List the catalogue |
| GET | `/courses/:id` | any logged-in user | One course |
| PATCH | `/courses/:id` | administrator | Update a course |
| DELETE | `/courses/:id` | administrator | Delete a course |

### POST `/courses`

```json
{
  "code": "CSEN 102", "name": "Introduction to Computer Science",
  "lectureHours": 2, "tutorialHours": 2, "labHours": 2,
  "courseType": "core", "faculty": "MET",
  "recommendedFor": [{ "major": "CSEN", "semester": 1 }],
  "offeringSeasons": ["Winter"],
  "prerequisites": ["CSEN 101"]
}
```

Returns `201 { course }`, with prerequisites as `{ code, name }`.

Input rules (400):
- `code`: 2–5 letters then 3–4 digits, any case or spacing; stored as `CSEN 102` (a 5th letter is a
  lowercase variant, e.g. `CHEMp 102`). Required.
- `name`: 2–100 characters. Required.
- `lectureHours`, `tutorialHours`, `labHours`: whole numbers 0–12; a missing one counts as 0.
- `creditHours` must **not** be sent: it is always lecture + tutorial + lab hours.
- `courseType`, `faculty`: required.
- `recommendedFor`: at least one entry, each major once; `semester` 1–10, optional.
- `offeringSeasons`: at least one, no repeats.
- `prerequisites`: course codes; defaults to none.

Business rules:
| Status | Rule |
|---|---|
| 400 | The course has at least one lecture, tutorial or lab hour |
| 400 | A course is not its own prerequisite, and no prerequisite is listed twice |
| 400 | A `core` course has a recommended semester for every major it lists |
| 400 | Each recommended semester falls in a season the course is offered in (odd semesters run in Winter, even in Spring) |
| 400 | Every prerequisite exists in the catalogue (and is not deleted) |
| 409 | The code is not already used by an active course |

If a **deleted** course has this code, it is brought back with the new data and keeps its id, so its
past offerings stay linked.

### GET `/courses`

Optional query filters: `courseType`, `major`, `offeringSeason`, `search` (part of the code or name,
any case, up to 100 characters). Returns `{ courses }` sorted by code. Deleted courses are not listed.

### GET `/courses/:id`

Returns `{ course }`. 400 for a malformed id; 404 if the course does not exist or is deleted.

### PATCH `/courses/:id`

Body: any of the create fields, at least one. A missing field is left unchanged. `creditHours` is
rejected and recalculated.

Returns `{ course, offeringsToAdjust }`.

| Status | Rule |
|---|---|
| 404 | The course exists and is not deleted |
| 400 | All the create rules hold for the course **as it would be after the update** |
| 409 | A new code is not used by another course. If it belongs to a deleted course: "create it again to bring it back" |
| 400 | New prerequisites exist |
| 400 | New prerequisites do not create a loop (A needs B, B needs A); the message shows the loop |

**When the hours change**, the update itself never touches offerings. `offeringsToAdjust` lists the
ongoing and upcoming offerings whose slots no longer match the new hours:

```json
{ "offeringId": "…", "term": "Winter 2026/2027", "timing": "upcoming",
  "changesNeeded": [{ "type": "Lecture", "groupNumber": 1, "meetings": 1, "expected": 2, "change": "add", "count": 1 }],
  "notes": [] }
```

Past offerings are history and are not listed. The administrator then fixes each one with the
"adjusting an offering" endpoints in section 3.

### DELETE `/courses/:id`

A soft delete: the course is marked deleted and hidden, so past offerings still show it.

Returns `{ message, deletedOfferings, removedFromPrerequisitesOf }`.

| Status | Rule |
|---|---|
| 404 | The course exists and is not already deleted |
| 409 | It has no **ongoing** offering (a term that has started and not ended) |
| 409 | No **upcoming** offering of it has assigned students |
| 409 | Each upcoming offering can itself be deleted (the delete-offering rules in section 3) |

Effects: upcoming offerings are deleted, past ones are kept, and the course is removed from every
other course's prerequisites.

### POST `/courses/import`

Body: `{ "csv": "<the file's text>" }`. Query: `?dryRun=true` only checks the file.

Columns (names match in any case or spacing):

| Column | Required | Format |
|---|---|---|
| `code`, `name`, `courseType`, `faculty` | yes | As in create |
| `recommendedFor` | yes | `CSEN:5;DMET:7` (the semester is optional: `CSEN`) |
| `offeringSeasons` | yes | `Winter;Spring` |
| `lectureHours`, `tutorialHours`, `labHours` | no | Empty counts as 0 |
| `creditHours` | no | Only checked against the sum of the hours |
| `prerequisites` | no | `CSEN 102;MATH 103` |

Rules:
| Status | Rule |
|---|---|
| 400 | The header has every required column, no unknown column and no repeated column |
| 400 | The file has at least one course row |
| 400 | Each row has as many values as the header, and passes every create rule |
| 400 | A given `creditHours` equals lecture + tutorial + lab hours |
| 400 | No code appears in more than one row |
| 400 | Every prerequisite is in the file or in the catalogue, and no loop exists once the file is applied |

**All or nothing.** If any row has a problem, nothing is saved and the answer is
`400 { valid: false, message, errors: [{ row, code, problems }] }` with every problem of every row.

Otherwise `200 { valid: true, created, updated, restored, offeringsToAdjust }`: new codes are
created, existing ones updated, deleted ones brought back, in one transaction. With `dryRun=true`
the same lists come back with `dryRun: true` and nothing is saved.

---

## 3. Course offerings

A course offering is one catalogue course given in one term to one or more study groups, with its
lecture, tutorial and lab slots (reqs 22, 23, 25, 26). **All endpoints are administrator only.**

| Method | Path | Purpose |
|---|---|---|
| POST | `/course-offerings` | Create an offering with its slots |
| GET | `/course-offerings?termId=&status=` | List a term's offerings |
| GET | `/course-offerings/:id` | One offering with all its slots |
| PATCH | `/course-offerings/:id` | Update instructors and/or eligible groups |
| DELETE | `/course-offerings/:id` | Delete an offering |
| POST | `/course-offerings/:id/slots` | Add one slot |
| PATCH | `/course-offerings/:id/slots/:slotId` | Update one slot |
| DELETE | `/course-offerings/:id/slots/:slotId` | Delete one slot |
| GET | `/course-offerings/:id/changes-needed` | What each group needs to match the course's hours |
| POST | `/course-offerings/:id/reduce-meetings` | Remove extra weekly meetings automatically |
| GET | `/course-offerings/:id/slot-options` | Safe times for a new meeting |

### The slot rules

These apply wherever slots are created or changed (create offering, add slot, update slot).

Shape of one slot (400 when malformed):
- `type`, `groupNumber` (≥ 1), `day`, `startTime`, `endTime`, `room` (1–20 characters, stored
  uppercase), `maxCapacity` (≥ 0): required.
- `lectureGroup`: **required** on tutorials and labs (the lecture group they belong to), **not
  allowed** on lectures.
- `instructorId`: optional.
- `assignedCount` is never accepted; only assigning students changes it.

Rules inside one offering (400):
1. A slot's times are exactly one of the five teaching slots.
2. A slot's instructor is one of the offering's instructors.
3. Slot types match the course's hours: a course with lab hours needs at least one lab slot, and a
   course with no lab hours cannot have any. The same holds for lectures and tutorials.
4. Two meetings of the same group do not overlap.
5. Tutorial N and Lab N are the same students, so they do not overlap either.
6. All tutorials and labs of group N name the same `lectureGroup`.
7. If the offering has lectures, each `lectureGroup` is one of its lecture groups.
8. A tutorial or lab does not overlap a meeting of its own lecture group. It may overlap another
   lecture group's lecture.
9. No two of the offering's slots use the same room, or the same instructor, at overlapping times.

Rules against the rest of the term:
| Status | Rule |
|---|---|
| 409 | **Room and instructor:** no slot overlaps another slot of the term in the same room or with the same instructor |
| 400 | **Study group structure:** a core offering has the same tutorial/lab groups, shared between lectures the same way, as the other core offerings of its study group. Different majors never share a group number in a semester. An offering shared by several majors contains every group of each of them |
| 409 | **Same students in two places:** no slot overlaps a slot of another course that the same students attend |

**Electives only get warnings** for the last two rules, since not every student takes them.

Warnings (never block):
- The course is not normally offered in the term's season.
- A group's meetings per week do not match the course's hours.
- An elective differs in structure from, or overlaps, the study group's other courses.
- A lecture-only course has several lecture groups, so its lectures could not be checked against other courses.

### POST `/course-offerings`

```json
{
  "courseCode": "CSEN 102", "termId": "…",
  "instructorIds": ["…"],
  "eligibleGroups": [{ "major": "CSEN", "semester": 1 }],
  "slots": [
    { "type": "Lecture", "groupNumber": 1, "day": "Sat", "startTime": "08:15", "endTime": "09:45", "room": "H14", "maxCapacity": 200 },
    { "type": "Tutorial", "groupNumber": 1, "lectureGroup": 1, "day": "Sun", "startTime": "08:15", "endTime": "09:45", "room": "C7.201", "maxCapacity": 25 }
  ]
}
```

Returns `201 { offering, warnings }`. A new offering is always `draft`; publishing is section 4.

Input rules (400): `instructorIds` at least one, no repeats; `eligibleGroups` at least one, each
major + semester pair once; `slots` at least one.

| Status | Rule |
|---|---|
| 404 | The course (not deleted) and the term exist |
| 400 | All eligible groups are in the **same semester**; a course taken in different semesters gets one offering per semester |
| 400 | The slot rules inside one offering |
| 409 | The course has no other offering in this term for any of the same study groups |
| 400 | Every instructor exists |
| 409 / 400 | The slot rules against the rest of the term |

The offering, its instructor links and its slots are saved together or not at all.

### GET `/course-offerings`

Query: `termId` (required), `status` (`draft` or `published`, optional).

Returns `{ term, offerings }`. Each offering is a summary: `_id`, `course` (code, name, credit
hours), `status`, `eligibleGroups`, `instructors`, and `groupCounts` such as
`{ "Lecture": 2, "Tutorial": 14, "Lab": 14 }` (groups, not meetings). Sorted by course code.

404 if the term does not exist, so a wrong id is not mistaken for "no offerings".

### GET `/course-offerings/:id`

Returns `{ offering }` with its course, term, instructors and every slot. Each slot includes
`maxCapacity`, `assignedCount` and the calculated `remainingCapacity`. 404 if it does not exist.

### PATCH `/course-offerings/:id`

Body, at least one of: `instructorIds`, `eligibleGroups`. Returns `{ offering, warnings }`.

`courseCode`, `termId`, `status` and `slots` are rejected with a message saying what to use instead.

| Status | Rule |
|---|---|
| 404 | The offering exists |
| 400 | Every instructor exists |
| 400 | An instructor who still teaches one of its slots cannot be removed; change those slots first |
| 400 | The eligible groups are all in one semester |
| 409 | No other offering of the course in the term serves any of the new study groups |
| 409 | A study group cannot be removed while student schedules or group timetables use the offering |
| 400 / 409 | The study group rules hold for the new set of groups |

### DELETE `/course-offerings/:id`

Returns `{ message, deletedSlots }`.

| Status | Rule |
|---|---|
| 404 | The offering exists |
| 409 | None of its slots has assigned students |
| 409 | No student schedule that is `Ready for Student Review`, `Processed` or `Reopened` uses one of its slots |
| 409 | No group timetable (template) contains one of its slots; remove it from the group first |
| 409 | No student was assigned between the check and the delete |

`Draft` schedules do not block: the slots are removed from them as part of the delete.

### POST `/course-offerings/:id/slots`

Body: one slot. Returns `201 { offering, warnings }`.

| Status | Rule |
|---|---|
| 404 | The offering exists |
| 400 | The course has hours for this slot type |
| 400 | The offering with the new slot passes the slot rules |
| 409 | The room and instructor are free in the term |
| 400 / 409 | The study group rules (warnings for electives) |
| 409 | If a group timetable already contains this group, the new meeting does not clash in it |

### PATCH `/course-offerings/:id/slots/:slotId`

Body, at least one of: `day`, `startTime` + `endTime` (always together), `room`, `instructorId`
(`null` removes it), `maxCapacity`, `lectureGroup`. Returns `{ offering, warnings }`.

`type`, `groupNumber` and `assignedCount` cannot be changed: delete the slot and add a new one.

| Status | Rule |
|---|---|
| 404 | The slot exists in this offering |
| 400 | `lectureGroup` is only for tutorials and labs |
| 400 | `maxCapacity` is not below the number of students already assigned |
| 400 | The offering with the changed slot passes the slot rules |
| 409 | The room and instructor are free in the term |
| 400 / 409 | The study group rules (warnings for electives) |
| 409 | The new time does not clash inside any group timetable that uses the slot |
| 409 | The lecture group cannot change while a group timetable uses the slot |
| 409 | No student was assigned meanwhile so that the new capacity is too low |

Students and group timetables point to the slot, so they follow a new day, time or room
automatically. A warning says how many assigned students are affected.

### DELETE `/course-offerings/:id/slots/:slotId`

Returns `{ message, removedFrom, warnings }`. `removedFrom` counts the schedule and timetable
entries the slot was taken out of.

| Status | Rule |
|---|---|
| 404 | The offering exists and the slot belongs to it |
| 409 | The slot is not in use: the same three checks as deleting an offering |
| 409 | It is not the last slot of a type the course has hours for |
| 409 | It is not the last meeting of a lecture group that tutorials or labs still belong to |
| 409 | It is not the last tutorial/lab of a group that another core offering of the study group has (warning only for electives) |

**Exception, the extra meeting.** If the course's hours now call for fewer weekly meetings than a
tutorial/lab group has, one of them may be deleted even while students or timetables use it. They
keep the group's other meeting.

### Adjusting an offering to its course's hours

Used after a course's hours change (see `offeringsToAdjust` in section 2).

#### GET `/course-offerings/:id/changes-needed`

Returns `{ offeringId, course, term, hours, changes, notes }`. Each change is
`{ type, groupNumber, lectureGroup, meetings, expected, change: "add" | "remove", count }`.
An empty `changes` means the offering matches the course's hours.

#### POST `/course-offerings/:id/reduce-meetings`

Body: `{ "type": "Lab", "groupNumber": 1 }`; without `groupNumber`, every group of that type.

In each group that meets more often than the hours call for, the earliest meetings of the week are
kept and the latest removed, also from student schedules and group timetables.

Returns `{ message, removed, removedFrom, warnings }`. 400 if no such group meets too often.

#### GET `/course-offerings/:id/slot-options`

Query: `type`, `groupNumber` (required); `lectureGroup` (required for a new tutorial/lab group);
`room`, `instructorId` (optional, checked when given).

Returns every day and teaching slot where a new meeting of that group would break no rule:

```json
{ "offeringId": "…", "group": { "type": "Lab", "groupNumber": 1, "lectureGroup": 1 },
  "options": [{ "day": "Mon", "startTime": "10:00", "endTime": "11:30", "warnings": [] }],
  "warnings": [], "notes": ["Also checked against the timetable(s) of L1/T1"] }
```

400 if the course has no hours for the type, if `lectureGroup` is missing for a new group, or if
the new group would break the study group structure of a core course.

---

## 4. Publishing

Requirement 27. One endpoint; it owns no data and works through the course offerings and schedules services.

### PATCH `/offerings/:offeringId/status` — administrator

Body: `{ "status": "published" }` or `{ "status": "draft" }`. Returns `{ offering }`.

| Status | Rule |
|---|---|
| 400 | `offeringId` is a valid id and `status` is `draft` or `published` (lowercase) |
| 404 | The offering exists |
| 400 | **Publishing:** the offering has at least one slot |
| 409 | **Unpublishing:** no schedule that is `Ready for Student Review`, `Processed` or `Reopened` uses one of its slots |

- Setting the status it already has succeeds and changes nothing.
- Publishing records who published it and when; unpublishing keeps that record.
- A `Draft` schedule does not block unpublishing.
- Group timetables (templates) do not block unpublishing either, but a template with an unpublished
  offering cannot receive students until it is fixed (section 5, assigning).

**Why it matters:** only published offerings appear in `GET /slots/available` and can be put in a
template.

---

## 5. Schedules

Standard schedule templates, assigning students, and the student views (reqs 28–34 and 49).
The routes have no common prefix.

| Method | Path | Role | Req |
|---|---|---|---|
| GET | `/slots/available` | coordinator | 28 |
| POST | `/lecture-groups` | coordinator | 28 |
| POST | `/tutorial-groups` | coordinator | 28 |
| GET | `/lecture-groups` | coordinator, administrator | 29 |
| PATCH | `/lecture-groups/:id` | coordinator | 29 |
| PATCH | `/tutorial-groups/:id` | coordinator | 29 |
| GET | `/template-groups/free-periods` | coordinator, administrator | helper |
| GET | `/slots/:id/move-options` | coordinator, administrator | helper |
| POST | `/schedules/assign` | coordinator | 30 |
| GET | `/schedules/me` | student | 31 |
| GET | `/students/:studentId/schedule` | advisor, coordinator, administrator | 31 |
| GET | `/schedules/me/courses` | student | 32 |
| GET | `/schedules/me/courses/:courseCode` | student | 33 |
| GET | `/schedules/me/swap-groups` | student | 34 |
| GET | `/schedules/me/pdf` | student | 49 |

A template has two levels. A **lecture group** holds the lecture slots a major and semester share.
A **tutorial group** under it holds its tutorial and lab slots and has a status. Both only link to
existing slots; no slot is created here.

### GET `/slots/available`

Query: `termId`, `major`, `semester` (required); `type` (optional).

Returns `{ slots }`: the slots of **published** offerings that list that major and semester in their
eligible groups. Each has `slotId`, `courseCode`, `courseName`, `type`, `groupNumber`,
`lectureGroup`, `day`, `startTime`, `endTime`, `room`, `instructor`, `maxCapacity`,
`remainingCapacity`. 404 if the term does not exist.

### POST `/lecture-groups` and POST `/tutorial-groups`

```json
{ "termId": "…", "major": "CSEN", "semester": 1, "lectureGroupNum": 1, "slotIds": ["…"] }
```
```json
{ "lectureGroupId": "…", "tutorialNum": 1, "slotIds": ["…"] }
```

Return `201 { lectureGroup }` or `201 { tutorialGroup }` with the group's slots. A new tutorial
group is always `Draft`. Nothing is saved when a rule fails.

| Status | Rule |
|---|---|
| 404 | The term exists (lecture group) / the parent lecture group exists (tutorial group) |
| 409 | The group number is not already used |
| 400 | Every slot id exists |
| 400 | A lecture group contains lectures only; a tutorial group tutorials and labs only |
| 400 | Each slot's offering is published, in the same term, and open to the group's major and semester |
| 400 | A course has one group per type (not Lecture 1 and Lecture 2) |
| 400 | A group that meets several times a week is included with all its meetings |
| 400 | Tutorial group: each course's lecture is in the parent lecture group |
| 400 | Tutorial group: each tutorial/lab belongs to that lecture (its `lectureGroup` matches) |
| 409 | No two slots overlap; for a tutorial group, also against the parent's lectures |

### GET `/lecture-groups`

Query: `termId` (required); `major`, `semester` (optional).

Returns `{ termId, lectureGroups }`: each lecture group with its lecture `slots` and its
`tutorialGroups` (`tutorialGroupId`, `group` label, `tutorialNum`, `status`, `studentCount`, `slots`).

### PATCH `/lecture-groups/:id`

Body, at least one of: `lectureGroupNum`, `slotIds`. Term, major and semester cannot change.

### PATCH `/tutorial-groups/:id`

Body, at least one of: `tutorialNum`, `slotIds`, `status`. The parent lecture group cannot change.

Both return the updated group plus `studentsUpdated`. `slotIds` **replaces** the slot list.

| Status | Rule |
|---|---|
| 404 | The group exists |
| 409 | A new number is not already used |
| 400 / 409 | A new slot list passes every create rule |
| 409 | Lecture group: every tutorial group under it still fits the new lectures |
| 409 | Each added slot has a free seat for every assigned student |
| 400 | `Published`: every course in the template has each part it has hours for (e.g. its lab) |
| 409 | `Draft`: no student is assigned to the group |

**Students follow the template.** When slots change, every assigned student loses the removed slots
and their seats and gains the added slots and a seat in each, in the same transaction. For a
lecture group this covers every student in the tutorial groups under it.

### GET `/template-groups/free-periods`

Query: `termId` (required); `major`, `semester` (optional).

Returns each lecture group and tutorial group with its `freePeriods`: the day and teaching slot
combinations in which it has nothing. A tutorial group's list already excludes its parent's lectures.

### GET `/slots/:id/move-options`

Query (optional, all three together): `day`, `startTime`, `endTime`.

Returns `{ slot, usedBy, requested, clashFree, clashes, freePeriods }`:
- `usedBy`: the templates that contain the slot. A lecture counts for its lecture group and every tutorial group under it.
- `clashFree`: whether the requested time is free in all of them (`null` when no time was sent).
- `freePeriods`: the periods free in every template that uses the slot; its own current time counts as free.

Only student-timetable clashes are looked at. Room and instructor clashes belong to section 3.
The course offerings module calls the same check before it changes or adds a slot.

### POST `/schedules/assign`

```json
{ "termId": "…", "tutorialGroupId": "…", "studentIds": ["…"] }
```

Each student gets a `Processed` schedule copied from the template (the parent's lectures plus the
group's tutorials and labs) and a seat in every slot. A student who already has a schedule that
term is reassigned, and seats they no longer need are released.

Returns `{ termId, tutorialGroupId, group, students: [{ userId, studentId, fullName, outcome }] }`
where `outcome` is `assigned`, `reassigned` or `unchanged`.

**All or nothing:** if any rule fails for any student, nobody is assigned.

| Status | Rule |
|---|---|
| 404 | The tutorial group exists |
| 400 | The group belongs to the given term |
| 409 | The group is `Published` |
| 409 | The template is still usable: offerings published, every meeting included, every course complete, no clashes |
| 400 | Every id is a student account |
| 400 | Each student is an active `normal` student of the group's major and semester |
| 409 | No student already has an advising schedule this term |
| 409 | Every slot has a free seat for each student who is new to it |

### Student views

`termId` is optional on these; without it the student's latest schedule is used.

| Endpoint | Returns |
|---|---|
| GET `/schedules/me` | `{ schedule }`: `scheduleId`, `studentId`, `termId`, `studentType`, `status`, `group`, `slots`, `week` (slots by day, sorted by start time), `daysOff` |
| GET `/students/:studentId/schedule` | The same, for any student (staff only) |
| GET `/schedules/me/courses` | `{ termId, courses: [{ courseId, code, name, creditHours }], totalCreditHours }` |
| GET `/schedules/me/courses/:courseCode` | `{ termId, course, slots }`; the code matches in any case or spacing |
| GET `/schedules/me/swap-groups` | `{ termId, currentGroup, groups }` |
| GET `/schedules/me/pdf` | The schedule as a PDF file, `schedule-<studentId>.pdf` |

**Who may see a schedule**
- Advisors, coordinators and administrators: any schedule, in any status.
- A normal student: only their own, and only when it is `Processed`.
- An advising student: only their own, when it is `Ready for Student Review` or `Processed`.
- A student's own schedule that is still hidden answers 404; someone else's answers 403.

**Other rules**
| Status | Endpoint | Rule |
|---|---|---|
| 404 | all | The student has a schedule (for that term) they may see |
| 404 | `/schedules/me/courses/:courseCode` | The course is in the student's schedule |
| 403 | `/schedules/me/swap-groups` | Only normal students can swap groups |
| 409 | `/schedules/me/pdf` | The schedule is `Processed`; a draft under review can be viewed but not downloaded |

**Swap groups** are the other `Published` tutorial groups of the same term whose set of course codes
is exactly the student's, with nothing extra and nothing missing. Each comes with its full week and
days off.

**The PDF** shows the student's name, id, major, semester and group, a timetable by day (days
without classes show "Day off"), the registered courses with credit hours, the total credit hours
and the days off. Errors on this endpoint are still JSON.
