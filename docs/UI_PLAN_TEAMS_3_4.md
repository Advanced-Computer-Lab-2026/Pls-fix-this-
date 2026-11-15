# Teams 3 & 4 UI Plan and Test Checklist

Source of truth for building the Teams 3 and 4 screens (Sprint 1) in the React client. Claude Code: follow this plan, the client conventions in `client/README.md`, and the backend conventions in `CLAUDE.MD`. Change backend code only in the "Fix first" step.

## Summary

Teams 3 and 4 own 20 Sprint 1 requirements worth 43 marks, and every one has a working route on `dev` (checked 9 Oct 2026). The client shell from the Teams 1 & 2 plan already exists (`client/`, on the `team1-ui` branch): session, role guards, `AppShell`, `DataTable`, `SearchBar`, `FilterPanel`, `StatusBadge`, `ConfirmDialog`, `Toast`, `Field`, `Button`, `lib/api.js`, `useQueryState`. Build on it; do not create a second set of components.

| Team | Reqs | Marks | Who uses the screens | Screens |
| --- | --- | --- | --- | --- |
| Team 3 | 16, 17, 18, 19, 20, 21, 22, 23, 25, 26, 128 | 22 | Administrator | Terms, Course catalogue, Course details/form, CSV import, Offerings, Offering details/form, Adjust offerings |
| Team 4 | 27, 28, 29, 30, 31, 32, 33, 34, 49 | 21 | Administrator, Coordinator, students, staff | Publish toggle, Templates, Template builder, Assign students, My schedule, My courses, Course details, Swap groups, Schedule PDF |

## Fix first (backend and seed)

| # | Problem | Breaks | Fix | Owner |
| --- | --- | --- | --- | --- |
| 1 | No route lists instructors. Creating or updating an offering needs `instructorIds`, but instructors exist only in the seed (`seed/createInstructors.js`). | Reqs 22, 25: the offering form has nothing to fill its instructor picker | Add `GET /api/course-offerings/instructors` (administrator) returning `{ instructors: [{ id, name }] }`, sorted by name. Put it above `/:id` in `courseOfferings.routes.js`. Add an API test | Team 3 |
| 2 | No seed creates the course catalogue any more: `seed/courses.seed.js` was removed in b820832 ("Requirements alignment"), and only `academic-records.seed.js` creates the few courses Team 5 needs. The shared contract asks for every CS/DMET course plus 10 electives in the evaluation database. | Reqs 19-26 and every Team 4 screen start from an almost empty catalogue | Keep a `seed/curriculum.csv` with the full MET/DMET curriculum and load it through the CSV import (req 128). That also rehearses the import for the evaluation | Team 3 |
| 3 | Seed students use majors `CS` and `Computer Engineering`. Courses, offerings and templates only use `CSEN` and `DMET`. | Req 30: assigning those students fails ("not a student of the group's major") | Change those seed majors to `CSEN` or `DMET` (`seed/testusers.js`, `seed/createTestUsers.js`). Optionally restrict `major` to `CSEN`/`DMET` in the user model | Whoever owns the seed (Teams 1/2) |

**Response shapes in this area:** terms, courses and offerings return Mongo's `_id` (not `id`). Team 4 returns named ids (`lectureGroupId`, `tutorialGroupId`, `scheduleId`). Read the right key; do not rename them in the client.

## Shared pieces to add

- **`api.download(path, filename)`** in `lib/api.js`: fetches with the Bearer token (and the same one-time refresh on 401), reads the body as a Blob, and triggers a file save. `lib/api.js` only handles JSON today. Team 4 (req 49) and Team 5 (req 56) both need it; whoever starts first adds it, the other reuses it.
- **`WeeklySchedule` component** (Team 4): a Sat-Thu grid with the five GUC periods (08:15-09:45, 10:00-11:30, 11:45-13:15, 13:45-15:15, 15:45-17:15). Each cell shows course code, course name, type (Lecture/Tutorial/Lab), group number and room. Takes the `schedule.week` / `schedule.slots` shape from `GET /api/schedules/me`. Team 5 reuses it on the advising details page, so keep it presentational (props in, no fetching).
- **`TermPicker`**: a select fed by `GET /api/academic-terms` (`{ terms }`, each with `phase`: upcoming, registration, ongoing, ended). Default to the term in `registration`, else `ongoing`, else the newest upcoming. Keep the choice in the URL (`?termId=`) with `useQueryState`. Used by Offerings, Publish, Templates, Assign and the student schedule pages.

## Menu additions (`session/menu.js`)

| Role | Add |
| --- | --- |
| Administrator | Terms `/admin/terms`, Courses `/admin/courses`, Offerings `/admin/offerings` |
| Coordinator | Templates `/templates`, Assign students `/templates/assign` |
| Normal student | My schedule `/schedule`, My courses `/schedule/courses`, Swap groups `/schedule/swap-groups` |
| Advising student | My schedule `/schedule`, My courses `/schedule/courses` |

## Team 3 screens (Administrator only)

| Req | Screen and route | Endpoint | What the screen must show or do |
| --- | --- | --- | --- |
| 16 | Terms `/admin/terms` + "New term" form | `GET /api/academic-terms`, `POST /api/academic-terms` | Table: name, academic year, season, phase badge, start/end. Form fields: `academicYear` (`2026/2027`), `season` (Winter, Spring, Summer Round 1, Summer Round 2), start, end, teaching start/end, registration start/end, advising deadline, swap deadline. All required. Show the server's date-order errors next to the form. |
| 17 | Edit term `/admin/terms/:id` | `GET /api/academic-terms/:id`, `PATCH /api/academic-terms/:id` | Same form prefilled; send only changed fields. |
| 18 | New course `/admin/courses/new` | `POST /api/courses` | Code (`CSEN 102`, normalised by the server), name, lecture/tutorial/lab hours (credit hours are calculated, never an input), type (core, elective, huma), faculty, recommended for (one row per major CSEN/DMET with a semester), offering seasons (Winter, Spring, Summer), prerequisites (course codes, picked from the catalogue). |
| 19 | Course catalogue `/admin/courses` + details `/admin/courses/:id` | `GET /api/courses?search=&courseType=&major=&offeringSeason=`, `GET /api/courses/:id` | Searchable, filterable table: code, name, credit hours, type, majors, seasons. Details show every field and prerequisites as links. |
| 20 | Edit course `/admin/courses/:id/edit` | `PATCH /api/courses/:id` | Prefilled form. If the response's `offeringsToAdjust` is not empty, go straight to the Adjust offerings screen (req 25 row). |
| 21 | Delete course (on details) | `DELETE /api/courses/:id` | Confirm dialog. Show the response's `message`, `deletedOfferings` and `removedFromPrerequisitesOf`. A 409 (ongoing offering) shows the server's message. |
| 128 | CSV import `/admin/courses/import` | `POST /api/courses/import?dryRun=true`, then `POST /api/courses/import` with `{ csv }` | Pick a file, read it as text in the browser, dry-run first. On `valid: false` show `errors` as a row-by-row table (row, code, problems). On valid show created / updated / restored codes and an "Import" button that sends the same text without `dryRun`. |
| 22 | New offering `/admin/offerings/new` | `POST /api/course-offerings` | Course (from the catalogue), term (`TermPicker`), instructors (multi-select from Fix 1), eligible groups (major + semester rows), and a slots editor: one row per meeting with type, group number, lecture group (tutorials/labs only), day (Sat-Thu), GUC period, room, instructor, max capacity. Show the response's `warnings`. |
| 23 | Offerings `/admin/offerings?termId=` + details `/admin/offerings/:id` | `GET /api/course-offerings?termId=&status=`, `GET /api/course-offerings/:id` | List per term: course code and name, status badge (draft/published), eligible groups, instructors, group counts. Details: every field plus all slots grouped by Lecture / Tutorial / Lab with day, time, room, instructor, capacity and assigned count. |
| 25 | Edit offering / slot (on details) | `PATCH /api/course-offerings/:id`, `PATCH /api/course-offerings/:id/slots/:slotId`, `POST /api/course-offerings/:id/slots`, `GET /api/course-offerings/:id/slot-options` | Offering: instructors and eligible groups only. Slot: day, time, room, instructor, capacity, lecture group. When adding a meeting, offer the safe times from `slot-options`. Show `warnings`. |
| 25 | Adjust offerings `/admin/offerings/:id/adjust` | `GET /api/course-offerings/:id/changes-needed`, `POST /api/course-offerings/:id/reduce-meetings` | Lists each needed change ("Lecture group 1 needs 1 more meeting"). Upcoming offerings must be resolved before leaving; ongoing ones are informational. Re-check `changes-needed` until it is empty. |
| 26 | Delete offering / slot (on details) | `DELETE /api/course-offerings/:id`, `DELETE /api/course-offerings/:id/slots/:slotId` | Confirm dialog naming what is removed. A 409 means students are still assigned; show the server's message ("Reassign or remove them first"). |

## Team 4 screens

| Req | Screen and route | Endpoint | What the screen must show or do |
| --- | --- | --- | --- |
| 27 | Publish toggle on Offerings list and details (Administrator) | `PATCH /api/offerings/:offeringId/status` body `{ status: 'published' \| 'draft' }` | Toggle per offering, plus "Publish all drafts" that calls it for each draft in the term and reports successes and failures. Unpublishing a used offering returns 409; show the server's message. |
| 28 | Templates `/templates?termId=&major=&semester=` (Coordinator; Administrator read-only) | `GET /api/lecture-groups?termId=&major=&semester=`, `GET /api/slots/available?termId=&major=&semester=&type=` | Pick term, major (CSEN/DMET), semester. Show each lecture group with its lectures and its tutorial groups (number, status, student count). "New lecture group": choose number and lecture slots from `slots/available?type=Lecture`. "New tutorial group" under a lecture group: number and tutorial/lab slots. Preview the timetable with `WeeklySchedule` while choosing. |
| 28 | Create calls | `POST /api/lecture-groups` `{ termId, major, semester, lectureGroupNum, slotIds }`, `POST /api/tutorial-groups` `{ lectureGroupId, tutorialNum, slotIds }` | Show 409 clash messages from the server next to the slot picker. |
| 29 | Edit template | `PATCH /api/lecture-groups/:id` `{ lectureGroupNum?, slotIds? }`, `PATCH /api/tutorial-groups/:id` `{ tutorialNum?, slotIds?, status? }`, `GET /api/template-groups/free-periods`, `GET /api/slots/:id/move-options` | Same builder, prefilled. `slotIds` replaces the whole list. A "Publish group" button sets `status: 'Published'` (needed before assigning). Warn that slot changes reach every assigned student. |
| 30 | Assign students `/templates/assign` (Coordinator) | `GET /api/students?studentType=normal&major=&currentSemester=` (Team 2's list, use `row.id`), `POST /api/schedules/assign` `{ termId, tutorialGroupId, studentIds }` | Pick term and a published tutorial group (shows major, semester, free seats). The student list is pre-filtered to normal students of that major and semester, with checkboxes and "select all". Reassigning is the same call. All-or-nothing: show the server's message on 400/409 (seats, wrong major, advising schedule). |
| 31 | My schedule `/schedule` (students) | `GET /api/schedules/me?termId=` | `WeeklySchedule`, group label (e.g. `L1/T3`), status, days off. Advising students only see a draft once it is Ready for Student Review; a 403/404 shows "Your schedule is not available yet". |
| 31 | Student's schedule (staff) | `GET /api/students/:studentId/schedule?termId=` (Mongo `id`) | A "Schedule" tab on Team 2's Student details page (coordinator, administrator) and on Team 5's advising details (advisor). Same `WeeklySchedule`. |
| 32 | My courses `/schedule/courses` | `GET /api/schedules/me/courses?termId=` | Table: code, name, credit hours; total credit hours in the footer. Rows open req 33. |
| 33 | Course details `/schedule/courses/:courseCode` | `GET /api/schedules/me/courses/:courseCode?termId=` | Lecture, tutorial and lab: group, day, time, room, instructor. |
| 34 | Swap groups `/schedule/swap-groups` (normal students) | `GET /api/schedules/me/swap-groups` | List of eligible group numbers; selecting one shows its full `WeeklySchedule` next to mine. Empty state when none match. Read-only in Sprint 1 (no submit button). |
| 49 | Download / print (on My schedule) | `GET /api/schedules/me/pdf?termId=` via `api.download` | "Download PDF" (only when status is Processed; 409 otherwise shows the server's message) and "Print" (`window.print()` with a print stylesheet that hides the shell). |

## Test checklist

Seed accounts: `admin@guc.edu.eg`, `coordinator@guc.edu.eg`, `student@student.guc.edu.eg` (normal) use `Password1234!`. Seed first: `node seed/terms.seed.js`, `node seed/createInstructors.js`, then import the curriculum CSV (Fix 2).

### Team 3

| ID | Req | Log in as | Steps | Expected |
| --- | --- | --- | --- | --- |
| T301 | 16 | Administrator | Create a term with every date in order | Term listed with the right phase |
| T302 | 16 | Administrator | Create a term with advising deadline after teaching end | Server's date error shown, nothing saved |
| T303 | 17 | Administrator | Change a term's swap deadline | Saved; list and details show the new date |
| T304 | 18 | Administrator | Create a course with hours 2/2/0 and one prerequisite | Credit hours calculated; prerequisite linked |
| T305 | 18 | Administrator | Create a course with an existing code | Server's duplicate message |
| T306 | 19 | Administrator | Search "csen", filter by type and season | Only matching courses; details open from a row |
| T307 | 20 | Administrator | Change a course's lecture hours that has an upcoming offering | Saved; Adjust offerings opens |
| T308 | 21 | Administrator | Delete a course that is a prerequisite of another | Confirm; message lists where it was removed from |
| T309 | 128 | Administrator | Import a CSV with one bad row | Dry run shows the row and its problems; nothing imported |
| T310 | 128 | Administrator | Import a valid CSV | Dry run lists created/updated; Import saves them |
| T311 | 22 | Administrator | Create an offering with instructors, 2 groups, lecture + tutorial + lab slots | Offering in the term's list as draft |
| T312 | 22 | Administrator | Create two slots in the same room and time | Server's clash message |
| T313 | 23 | Administrator | Open the term's offerings, then one offering | Every field and every slot with capacity and assigned count |
| T314 | 25 | Administrator | Move a slot to a safe time from slot options | Saved; details show the new time |
| T315 | 26 | Administrator | Delete a slot, then an offering | Confirm each; both gone; 409 message if students are assigned |
| T316 | All | Coordinator | Open `/admin/courses` directly | Redirected; no admin menu items |

### Team 4

| ID | Req | Log in as | Steps | Expected |
| --- | --- | --- | --- | --- |
| T401 | 27 | Administrator | Publish a draft offering, then unpublish it | Badge flips both ways |
| T402 | 27 | Administrator | Unpublish an offering used by a processed schedule | Blocked with the server's message |
| T403 | 28 | Coordinator | Build a lecture group and a tutorial group for CSEN semester 5 | Only published, eligible slots offered; timetable preview fills |
| T404 | 28 | Coordinator | Add two overlapping slots to one group | Server's clash message |
| T405 | 29 | Coordinator | Swap a tutorial slot, then publish the group | Saved; status Published |
| T406 | 30 | Coordinator | Assign 2 normal students to the published group | Both get a Processed schedule; student count rises |
| T407 | 30 | Coordinator | Assign to a draft group, or past capacity | Server's message; nobody assigned |
| T408 | 31 | Normal student | Open My schedule | Weekly grid with code, name, type, time, room; group label |
| T409 | 31 | Coordinator | Open a student's Schedule tab | Same grid as the student sees |
| T410 | 31 | Advising student | Open My schedule before Ready for Student Review | "Not available yet" |
| T411 | 32 | Normal student | Open My courses | Every course with credit hours and the right total |
| T412 | 33 | Normal student | Click a course | Its lecture, tutorial and lab details |
| T413 | 34 | Normal student | Open Swap groups, pick one | Only groups with exactly my courses; full timetable shown |
| T414 | 49 | Normal student | Download PDF, then Print | PDF saves; print preview shows only the schedule |
| T415 | 28-30 | Normal student | Open `/templates` directly | Redirected |

After every screen passes, run one Playwright pass at 1440 px and 390 px wide: no horizontal scroll, no console errors, the weekly grid readable on mobile (scrolls inside its own box).

## Build order

Work on branches off `dev` after the client shell is merged (`team3-ui`, `team4-ui`). Teams 3 and 4 share term and offering data, so agree on `TermPicker` and `WeeklySchedule` on day 1.

1. **Fix first** (both): instructors route and curriculum CSV (Team 3), seed majors (seed owner).
2. **Shared pieces** (Team 4): `TermPicker`, `WeeklySchedule`, `api.download`.
3. **Terms and course catalogue** (Team 3): reqs 16-21, checks T301-T308, T316.
4. **CSV import** (Team 3): req 128, checks T309-T310.
5. **Offerings and slots** (Team 3): reqs 22, 23, 25, 26, checks T311-T315.
6. **Publishing and templates** (Team 4): reqs 27-29, checks T401-T405, T415.
7. **Assign students** (Team 4): req 30, checks T406-T407.
8. **Student schedule views** (Team 4): reqs 31-34, 49, checks T408-T414.
9. **Polish pass** (both): `/impeccable audit` then `/impeccable polish`; Playwright screenshots at 1440 px and 390 px.
10. **Rehearsal**: re-seed, run all 31 checks in evaluator order: admin setup (terms, courses, offerings, publish), then coordinator templates and assignment, then student views.
