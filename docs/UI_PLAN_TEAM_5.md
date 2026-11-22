# Team 5 UI Plan and Test Checklist

Source of truth for building the Team 5 screens (Sprint 1) in the React client. Claude Code: follow this plan, the client conventions in `client/README.md`, and the backend conventions in `CLAUDE.MD`. Change backend code only in the "Fix first" step.

## Summary

Team 5 owns 10 Sprint 1 requirements worth 23 marks, and every one has a working route on `dev` (checked 9 Oct 2026). The client shell from the Teams 1 & 2 plan already exists (`client/`, on the `team1-ui` branch). Team 2's Students list (`pages/students/`) is the pattern to copy for the advising list: same `DataTable`, `SearchBar`, `FilterPanel`, `StatusBadge` and `useQueryState`. Do not create a second set of components.

The advising details page is the hub for most Sprint 2 advising features, so build it as a page with tabs that later teams can add to.

| Req | Who | Screen |
| --- | --- | --- |
| 50, 51, 52 | Advisor | Advising students list with search and filters |
| 53 | Advisor | Advising details page (tabs) |
| 54 | Advising student, Advisor, Coordinator | Academic history |
| 55, 56 | Advising student, Advisor, Coordinator | Transcript by year + PDF |
| 57 | Advising student | My scheduling preferences |
| 58 | Advisor, Coordinator | Student's preferences (read-only) |
| 61 | Advisor, Coordinator | Mandatory-course candidates |

## Fix first (backend and seed)

| # | Problem | Breaks | Fix | Owner |
| --- | --- | --- | --- | --- |
| 1 | `toListItem()` in `advising.service.js` returns the university `studentId` but not the Mongo `id`. Team 4's `GET /api/students/:studentId/schedule` needs the Mongo id, and advisors cannot use Team 2's list to get it. | Req 31 for advisors: the Schedule tab on the advising details page cannot load | Add `id: student._id` as the first field of `toListItem()`, the same fix Team 2 made. It flows into the list and the details response | Team 5 |
| 2 | Seed advising students `TEST001` and `TEST002` (`seed/createTestUsers.js`) are not in `XX-XXXX` format, and their major is `Computer Engineering`. | Every Team 5 route rejects the IDs (400). Remaining courses (req 54) and mandatory candidates (req 61) are looked up by major, so they come back empty | Change the IDs to `XX-XXXX` (e.g. `64-90001`, `64-90002`) and the majors to `CSEN` or `DMET`. Optionally add the `XX-XXXX` pattern and the major list to the user model | Whoever owns the seed (Teams 1/2) |
| 3 | The evaluation database needs the full CS/DMET curriculum; today only the courses `academic-records.seed.js` creates exist. | Remaining courses (req 54) and mandatory candidates (req 61) are incomplete | Covered by Team 3's curriculum CSV (Teams 3 & 4 plan, Fix 2). Run it before `npm run seed:team5` | Team 3 |

**Two student keys:** Team 5's routes take the university ID (`58-1001`, `64-12345`); Team 4's schedule route takes the Mongo `id`. After Fix 1 the advising list and details return both. The advising student's own `studentId` comes from the profile (`useSession().profile.studentId`).

## Shared pieces

- **`api.download(path, filename)`** in `lib/api.js` (also in the Teams 3 & 4 plan): fetch with the Bearer token and the one-time refresh, read a Blob, save the file. Whoever starts first adds it.
- **`WeeklySchedule`** (built by Team 4): reuse it for the Schedule tab. If Team 4 has not merged it yet, show a placeholder tab and wire it later.
- **`StudentHeader`**: name, student ID, GUC email, major, semester, standing, GPA, completed hours, assigned advisor, workflow status badge and blocking step. Used at the top of the advising details page and of each academic page.
- **Academic pages take a `studentId` prop**, so the same components serve three places: the advising student's own menu pages, the advisor's details tabs, and the coordinator's tabs on Team 2's Student details page.

## Menu additions (`session/menu.js`)

| Role | Add |
| --- | --- |
| Advisor | Advising students `/advising` (make it the advisor's home) |
| Advising student | Academic history `/academic-history`, Transcript `/transcript`, Preferences `/preferences` |
| Coordinator | No new menu item; add tabs to Team 2's Student details page for advising students (see req 54-61 rows) |

## Screens

| Req | Screen and route | Endpoint | What the screen must show or do |
| --- | --- | --- | --- |
| 50 | Advising students `/advising` (Advisor) | `GET /api/advising/students` → `{ students }` | All advising students, including other advisors' students. Columns: student ID, full name, GUC email, major, semester, standing, advising reasons, assigned advisor, workflow status badge, blocking step, last update, pending request types. The API returns every match at once, so page the table in the client. |
| 51 | Search on the list | `?search=` | One box for student ID, full name or GUC email, partial match, debounced. "No advising students found" on an empty result. |
| 52 | Filters on the list | `GET /api/advising/advisors` → `{ advisors }`, then `?advisor=&major=&reason=&status=&pendingType=` | Advisor (with a "My assigned students" shortcut that sets `advisor` to the logged-in user's `id`), major, advising reason (probation, failed_courses, unattended_courses, undeclared_major, transfer), schedule status (advising statuses), pending request type (slot_change, mandatory_removal, extra_hours). Filters combine with search; removable chips and "Clear all"; state in the URL. Show readable labels for the snake_case values. |
| 53 | Advising details `/advising/:studentId` (Advisor) | `GET /api/advising/students/:studentId` → `{ student }` | Opens on row click from any search or filter result. `StudentHeader` on top, then tabs: Academic history, Transcript, Preferences, Mandatory candidates, Schedule. Leave room for Sprint 2 tabs (draft schedule, requests). |
| 54 | Academic history (own page `/academic-history`, tab for staff) | `GET /api/academic-records/:studentId/history` → `{ student, completedCourses, currentCourses, remainingCourses }` | Header: advisor, major, GPA, completed hours, current semester. Three sections: completed courses with grades, current courses, remaining courses with credit hours, prerequisites and offering seasons. An advising student only ever requests their own ID. |
| 55 | Transcript (own page `/transcript`, tab for staff) | `GET /api/academic-records/:studentId/transcript/years` → `{ years }`, then `GET /api/academic-records/:studentId/transcript?year=` | Year picker from `years` (default the latest). Show every term of that year in order: Winter, Spring, Summer, first makeup, second makeup, where present, each with course, grade, credit hours and the term GPA. |
| 56 | Download transcript (on the transcript view) | `GET /api/academic-records/:studentId/transcript/pdf?year=` via `api.download` | "Download PDF" for the displayed year. The server names the file. |
| 57 | My preferences `/preferences` (Advising student) | `GET /api/academic-terms` (pick the term), `GET /api/schedule-preferences/:termId` → `{ term, preferences, disclaimer }`, `PUT /api/schedule-preferences/:termId` | Show the advising deadline and the server's `disclaimer`. Sections: preferred days, avoided days, desired days off (Saturday-Thursday), preferred times and avoided times (optional day + from/to GUC period 1-5: 08:15, 10:00, 11:45, 13:45, 15:45), preferred groups (group number), note (max 500 characters). Every item has a priority inside its section; let the student reorder with up/down buttons and send `priority` 1, 2, 3. When `term.isOpen` is false, show the form read-only with "The advising deadline has passed". Show the server's per-item errors. |
| 58 | Student's preferences (tab, Advisor and Coordinator) | `GET /api/schedule-preferences/students/:studentId/terms/:termId` | Read-only: latest preferences per section in priority order, note, last update time. "No preferences submitted" when empty (the student can still get a schedule). Same term picker as req 57. |
| 61 | Mandatory candidates (tab, Advisor and Coordinator) | `GET /api/advising/students/:studentId/mandatory-candidates` → `{ mandatoryCandidates }` | Table of failed and unattended courses, each labelled "Failed" or "Unattended", with credit hours. Empty state: "No mandatory courses". |
| 31 | Schedule tab (Advisor) | `GET /api/students/:id/schedule` (Mongo `id`, needs Fix 1) | Team 4's `WeeklySchedule`. "No schedule yet" on 404; the server's message on 403 (a draft the advisor may not see). |
| 54-61 | Tabs on Team 2's Student details (Coordinator) | Same endpoints, using `row.studentId` | Show the Academic history, Transcript, Preferences and Mandatory candidates tabs only for advising students. |

## Test checklist

Seed first: Team 3's curriculum CSV, then `npm run seed:team5`. Accounts: `advisor@guc.edu.eg` and `coordinator@guc.edu.eg` use `Password1234!`; `advisor2@guc.edu.eg` uses `Password1234!`; use an advising student with an `XX-XXXX` ID and a transcript (from `seed/advising.seed.js` and `seed/academic-records.seed.js`).

| ID | Req | Log in as | Steps | Expected |
| --- | --- | --- | --- | --- |
| T501 | 50 | Advisor | Open Advising students | Every advising student, including other advisors'; all columns filled |
| T502 | 50 | Coordinator, then a student | Open `/advising` directly | Redirected; no menu item |
| T503 | 51 | Advisor | Search by full ID, part of a name, an email, then `zzz` | Correct matches; empty state for `zzz` |
| T504 | 52 | Advisor | Click "My assigned students" | Only students assigned to me |
| T505 | 52 | Advisor | Apply each filter alone, then two together, then Clear all | Every row matches; Clear all restores the list |
| T506 | 53 | Advisor | Filter, then click a result row | That student's details open with the header filled |
| T507 | 54 | Advisor | Open Academic history | Completed with grades, current, remaining with credit hours, prerequisites and seasons |
| T508 | 54 | Advising student | Open Academic history from the menu | My own history; GPA and completed hours shown |
| T509 | 54 | Advising student | Request another student's history URL (`/api/academic-records/<other ID>/history`) | Refused by the server; no data shown |
| T510 | 55 | Advisor | Pick each attended year | Winter, Spring, Summer and makeups where present |
| T511 | 56 | Advising student | Download the displayed transcript | PDF of that year saves |
| T512 | 57 | Advising student | Add a preferred day, an avoided time range and a note; reorder; save; reload | Saved in the same order; last update shown |
| T513 | 57 | Advising student | Enter a time range with from after to | Server's message next to the item; nothing saved |
| T514 | 57 | Advising student | Open Preferences for a term past its advising deadline | Read-only with the deadline message |
| T515 | 58 | Advisor | Open the Preferences tab for the student from T512 | Same preferences, in priority order, with the update time |
| T516 | 58 | Coordinator | Open Preferences for a student who submitted none | "No preferences submitted" |
| T517 | 61 | Advisor | Open Mandatory candidates for a student with a failed and an absent course | Both listed, labelled Failed and Unattended |
| T518 | 31 | Advisor | Open the Schedule tab | Weekly grid, or "No schedule yet" |
| T519 | 54-61 | Coordinator | Open an advising student from Team 2's Students list | Academic tabs present and filled; absent for a normal student |

After every screen passes, run one Playwright pass at 1440 px and 390 px wide: no horizontal scroll, no console errors, tables and the transcript readable on mobile.

## Build order

Work on a branch off `dev` after the client shell is merged (`team5-ui`).

1. **Fix first**: `id` in `toListItem()` (Team 5); seed IDs and majors (seed owner); curriculum CSV (Team 3).
2. **Advising list** (reqs 50-52): copy Team 2's Students page structure. Checks T501-T505.
3. **Details page and `StudentHeader`** (req 53): tabs with placeholders. Check T506.
4. **Academic history and transcript + PDF** (reqs 54-56): components that take `studentId`; wire them to the menu pages, the advisor tabs and the coordinator tabs. Checks T507-T511, T519.
5. **Preferences** (reqs 57, 58). Checks T512-T516.
6. **Mandatory candidates and Schedule tab** (req 61, req 31 for advisors). Checks T517-T518.
7. **Polish pass**: `/impeccable audit` then `/impeccable polish`; Playwright screenshots at 1440 px and 390 px.
8. **Rehearsal**: re-seed and run all 19 checks in evaluator order: advisor list and details first, then the student's own pages, then the coordinator's view.
