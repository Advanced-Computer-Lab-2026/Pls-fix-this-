# Teams 1 & 2 UI Plan and Test Checklist

Source of truth for building the React client for Teams 1 and 2 (Sprint 1). Claude Code: follow this plan, the backend conventions in `CLAUDE.MD`, and do not change backend behaviour unless a step says so.

## Summary

Teams 1 and 2 own 16 Sprint 1 requirements worth 55 marks, and the backend for all 16 already exists on `dev`. There is no frontend yet: `client/` is empty, so this plan builds the React client from zero.

All backend gaps found during planning are closed as of 9 Oct 2026 (student `id` in list rows, advisors filtered to the advising system, `GET /api/advisors`, `GET /api/users` for the administrator).

| Team | Reqs | Marks | Screens |
| --- | --- | --- | --- |
| Team 1 | 1, 2, 3, 4, 5, 10, 89 | 29 | Login, Reset password, Profile, Notifications, Wallet, Accounts, App shell |
| Team 2 | 6, 7, 8, 9, 11, 12, 13, 14, 15 | 26 | Students list, Student details, Advisor management, Assign advisor, My advisor |

**Response shapes differ between modules.** Team 1 endpoints return `{ profile }`, `{ user }`, `{ users, page, limit, total }`, `{ notifications }`, or the wallet object directly. Team 2 endpoints return `{ success, data, pagination? }` and errors as `{ success: false, message }`. The client's `api.js` helper must unwrap both.

## App setup and shared shell

The shell is Team 1's shared contract and every other team builds inside it, so it ships first.

**Stack:** Vite + React + React Router, one `api.js` helper on top of `fetch`. No UI kit; Impeccable sets the design tokens once and every screen reuses the same base components.

**Dev proxy:** in `vite.config.js`, proxy `/api` to `http://localhost:<PORT>` (PORT from `server/.env`). The refresh cookie is `sameSite: strict` on path `/api/auth`, so the browser only sends it when the client and API share one origin. The proxy gives you that without CORS issues.

**Session handling (matches the existing auth module):**

1. Login: `POST /api/auth/login` returns `{ accessToken, user }`. Keep the token in memory (React context), never in localStorage.
2. Every call sends `Authorization: Bearer <token>`.
3. On app load and on any 401: call `POST /api/auth/refresh` once, retry the request, and send the user to `/login` if refresh fails.
4. Access tokens last 15 minutes and refresh tokens 7 days, so a reloaded page should keep the user logged in.

**Roles and menu:** `role` is one of `student`, `advisor`, `coordinator`, `administrator`. Advising vs normal student comes from `studentType` on the profile (`GET /api/users/me/profile`).

| Role | Menu items |
| --- | --- |
| Normal student | Profile, Notifications |
| Advising student | Profile, Notifications, Wallet, My advisor |
| Advisor | Profile, Notifications |
| Coordinator | Students, Advisors, Profile, Notifications |
| Administrator | Students, Accounts, Profile, Notifications |

**Shared components (build once; Team 2's list pattern is reused by Team 5 and ~10 Sprint 2 lists):** `AppShell` (sidebar + top bar with notification bell and logout), `ProtectedRoute` (redirects by role), `DataTable` (columns, row click, empty state, pagination), `SearchBar`, `FilterPanel` (driven by a filter definition array), `StatusBadge` (one color per workflow status), `ConfirmDialog`, `Toast`.

**Test ids:** every element a test touches gets a `data-testid` named `<screen>-<element>`, for example `login-email`, `students-row`, `advisors-add-button`.

## Team 1 screens

| Req | Screen and route | Endpoint | What the screen must show or do |
| --- | --- | --- | --- |
| 1 | Login `/login` | `POST /api/auth/login` | Email + password, no sign-up link. Hint that emails end in `@guc.edu.eg` or `@student.guc.edu.eg`. Show the server's message for a deactivated account (403) and for wrong credentials. Redirect by role after login. |
| 2 | Reset password `/reset-password` | `POST /api/auth/password-reset/request`, `/verify`, `/confirm` | Three steps on one page: email, 6-digit code, new password. Live checklist for the rules: 8+ characters, uppercase, lowercase, digit, special character. "Resend code" disabled for 60 seconds. On 429 show the wait time from `Retry-After`. End on login with a success toast. |
| 3 | Logout (top bar) | `POST /api/auth/logout` | Clears the in-memory token and goes to `/login`. Back button must not reopen a protected page. |
| 4 | Profile `/profile` | `GET /api/users/me/profile` | Everyone: full name, GUC email, role. Students also: student ID, student type, major, current semester, academic standing, schedule status. Advising students: assigned advisor, or "No advisor assigned yet". No way to view another user's profile. |
| 5 | Notifications `/notifications` + bell | `GET /api/notifications`, `PATCH /api/notifications/:id/read` | Newest first, title, message, time ago, unread dot. Clicking marks it read and the bell count drops. Empty state when there are none. |
| 10 | Accounts `/admin/accounts` + toggle on student details | `GET /api/users?search=&role=&accountStatus=&page=&limit=`, `PATCH /api/users/:id/status` body `{ isActive }` | Administrator only. Search + role and status filters. Active/Inactive badge and a toggle with a confirm dialog that says history is kept. The PATCH response has the same shape as a list row, so replace the row in place. After deactivating, that user's login shows the deactivated message. |
| 89 | Wallet `/wallet` | `GET /api/wallets/me` | Advising students only (hide the menu item for normal students; the API answers 403). Balance card: amounts are stored in piasters, so divide by 100 and show the currency. History table: date, credit/debit, source, reference, amount, balance after. Credits green with +, debits with −. |

## Team 2 screens

The Students list is the most reused screen in the project, so build it as the generic `DataTable` + `SearchBar` + `FilterPanel` and keep all list state in the URL query string.

| Req | Screen and route | Endpoint | What the screen must show or do |
| --- | --- | --- | --- |
| 6 | Students `/students` | `GET /api/students?page=&limit=` | Coordinator and administrator. Columns: full name, GUC email, student ID, type, major, semester, assigned advisor (or —), workflow status badge, blocking step, last update. Pagination from `pagination.totalPages`. The status is read-only: no edit control anywhere. |
| 7 | Search box on Students | `?search=` | One box for student ID, full name or GUC email, partial match. Debounce about 300 ms. Shows "No students found" on an empty result. |
| 8 | Filter panel on Students | `GET /api/students/filter-options`, then `?studentType=&advisor=&major=&currentSemester=&academicStanding=&workflowStatus=&blockingStep=&accountStatus=` | Eight filters, options loaded from filter-options. Workflow status options switch with student type (normal vs advising lists). Filters combine with search (AND). Active filters shown as removable chips and a "Clear all". |
| 9 | Student details `/students/:id` | `GET /api/students/:id` (use `row.id`) | Opens on row click from any search or filter result. Shows every list field plus created and updated dates. Coordinator sees "Assign advisor" for advising students; administrator sees the account toggle (req 10). Leave empty tabs for Advising info and History (Sprint 2). |
| 11 | Advisors `/advisors` | `GET /api/advisors`, `GET /api/advisors/lookup?email=`, `POST /api/advisors` body `{ gucEmail }` | Coordinator only. List current advisors (name, email, active/inactive, `assignedStudentCount`). Type an email, the advisor's full name appears before the Add button is enabled. Messages for not found (404), deactivated (400) and already added (409). |
| 12 | Advisors `/advisors` | `DELETE /api/advisors?email=` | "Remove an advisor" form, same as Add: enter the GUC email, the full name is looked up (only advisors in the advising system can be removed), then a confirm dialog says their N students become unassigned and history is kept. |
| 13 | Toasts on add/remove | Same calls, field `emailSent` | Show "Advisor added, email sent" or "Advisor added, email could not be sent". The email itself is tested in the inbox, not the UI. |
| 14 | Assign dialog on Student details | `PUT /api/advisors/students/:studentId` body `{ advisorId }` (`:studentId` is the Mongo `id`) | Advising students only. Dropdown from `filter-options.advisors`, current advisor preselected via `assignedAdvisor.id`. Wording changes to "Reassign" when one exists. The details page refreshes with the new advisor. |
| 15 | My advisor `/my-advisor` (or a card on Profile) | `GET /api/advisors/mine` | Advising students only. Advisor's name and GUC email as a `mailto:` link, or "No advisor assigned yet". |

## Test checklist

Run these 34 checks on the seeded database. Seed accounts: `admin@guc.edu.eg`, `coordinator@guc.edu.eg`, `advisor@guc.edu.eg` and `student@student.guc.edu.eg` (normal) use `Password1234!`; `test.advising@student.guc.edu.eg` and `advisor2@guc.edu.eg` use `Password1234!`.

### Team 1

| ID | Req | Log in as | Steps | Expected |
| --- | --- | --- | --- | --- |
| T01 | 1 | Each of the 5 roles | Log in with valid credentials | Lands on the role's home; menu matches the role table |
| T02 | 1 | None | Valid email, wrong password | Error shown, stays on login |
| T03 | 1 | None | Email `someone@gmail.com` | Message that a GUC email is required |
| T04 | 1, 10 | Deactivated user | Log in after the admin deactivated the account | Refused with the deactivated message |
| T05 | 1 | Any | Reload the page while logged in | Still logged in |
| T06 | 2 | None | Request a code for a real email | Generic message; 6-digit code arrives |
| T07 | 2 | None | Wrong code, then the right one | Wrong errors; right opens the new-password step |
| T08 | 2 | None | New password `password` | Checklist shows missing rules; not accepted |
| T09 | 2 | None | Set a valid new password, log in | New password works, old one fails |
| T10 | 2 | None | Click Resend twice within 60 s | Second resend blocked with a wait message |
| T11 | 3 | Any | Log out, press Back, open `/profile` | Back to `/login` each time |
| T12 | 4 | Coordinator | Open Profile | Name, email, role only |
| T13 | 4 | Advising student | Open Profile | All student fields, schedule status, assigned advisor |
| T14 | 4 | Normal student | Open Profile | Student fields, no advisor |
| T15 | 5 | Any with notifications | Open bell, click an unread one, reload | Newest first; marked read; count drops and stays |
| T16 | 10 | Administrator | Deactivate a student and an advisor, then reactivate both | Badge flips; login blocked then allowed; accounts still listed |
| T17 | 10 | Coordinator | Open `/admin/accounts` directly | Redirected; no toggle on student details |
| T18 | 89 | Advising student | Open Wallet | Balance in pounds; history with all 6 columns; balances add up |
| T19 | 89 | Normal student | Look for Wallet, open `/wallet` | No menu item; page says wallet not available |

### Team 2

| ID | Req | Log in as | Steps | Expected |
| --- | --- | --- | --- | --- |
| T20 | 6 | Coordinator | Open Students | All 10 columns, both student types, pagination works |
| T21 | 6 | Coordinator | Look for a way to edit a workflow status | None exists; status is a read-only badge |
| T22 | 6 | Student, then advisor | Open `/students` directly | Redirected; no Students menu item |
| T23 | 7 | Coordinator | Search by full ID, part of a name, an email, then `zzz` | Correct matches each time; "No students found" for `zzz` |
| T24 | 8 | Coordinator | Apply each of the 8 filters alone | Every row matches the filter |
| T25 | 7, 8 | Coordinator | Type = advising + a search term, then Clear all | Results match both; Clear all restores the full list |
| T26 | 8 | Coordinator | Switch student type between normal and advising | Workflow status options change to that type's list |
| T27 | 9 | Coordinator | Filter, then click a result row | Details of that exact student open |
| T28 | 11 | Coordinator | Type an advisor email not yet added | Full name appears; Add enabled; success toast |
| T29 | 11 | Coordinator | Add an unknown email, then an already-added advisor | Not-found and already-added messages |
| T30 | 12 | Coordinator | Remove an advisor who has students | Confirm dialog shows the count; advisor leaves the list; their students show no advisor |
| T31 | 13 | Advisor's inbox | After T28 and T30 | One email for added, one for removed |
| T32 | 14 | Coordinator | Assign an advisor to an advising student, then reassign | Details and list show the new advisor each time |
| T33 | 14 | Coordinator | Open a normal student's details | No assign button |
| T34 | 15 | Advising student | Open My advisor before and after T32 | Name and email shown; changes after reassignment |

After every screen passes, run one Playwright pass at 1440 px and 390 px wide: no horizontal scroll, no console errors, every table readable on mobile.

## Build order

Build in this order so nobody waits: shell and login unblock every screen, and Team 2's list is reused by Team 5. Each team works on its own branch off `dev` (`team1-ui`, `team2-ui`); step 1 merges into `dev` first.

1. **Shell and design system (Team 1).** Vite client in `client/`, session layer, `ProtectedRoute`, role menu, `/impeccable init`, shared components.
2. **Login, reset password, logout (Team 1).** Reqs 1-3, checks T01-T11.
3. **Students list and details (Team 2).** Reqs 6-9, checks T20-T27.
4. **Profile, notifications, wallet, accounts (Team 1).** Reqs 4, 5, 10, 89, checks T12-T19.
5. **Advisors, assign, my advisor (Team 2).** Reqs 11-15, checks T28-T34.
6. **Polish pass (both).** `/impeccable audit` then `/impeccable polish`; Playwright screenshots at 1440 px and 390 px.
7. **Rehearsal.** Re-seed the database and run all 34 checks in the order an evaluator would.
