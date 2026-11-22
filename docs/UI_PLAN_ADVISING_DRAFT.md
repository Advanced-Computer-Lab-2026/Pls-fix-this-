# UI plan: advising students' draft schedules (Team 4, reqs 62, 71-74, 80)

Decisions made req by req.

**Where it lives (after merging `ui/seif2`):** the **"Draft schedule"** tab of the shared student
workspace (`client/src/pages/advising/StudentWorkspace.jsx`), on the advisor's advising details page
(`/advising/:studentId?tab=schedule`) and the coordinator's student page (`/students/:id?tab=schedule`).
The screen is `client/src/pages/advising/DraftSchedule.jsx`, in seif's design (Panel, Dialog, Toolbar,
Badge): the decisions below are kept, with seif's layout: preferences panel on top (Hide/Show), the
term toolbar with Save draft / Mark ready, the weekly grid, then Courses beside Credit hours and the
Ready check. Its pure helpers are in `draftRules.js` next to it. Req 37 is on seif's Swap groups page
(`client/src/pages/schedule/SwapGroupsPage.jsx`, tab "Requests for my group").

## Req 62: Create the draft

**Top of the tab**
- **Term dropdown:** all future terms; the soonest is selected by default.
- **"Student preferences" box:** collapsible, **open** by default (days off, times, groups, note,
  priority order, last updated). If none were submitted, it says so.

**What the tab shows**

| Situation | Tab shows |
|---|---|
| Own advisor or coordinator, no schedule in the term | "No draft yet for <term>" + **Create draft** |
| A draft already exists | It opens directly (req 74 Resume) with "Last saved by X at hh:mm" |
| Schedule is Ready for Student Review / Processed | Status badge + the schedule read-only; no Create |
| Advisor who isn't the student's advisor | No Create button; the schedule read-only if there is one (req 31's view), else "No schedule yet" |

**Creating**
1. **Create draft** opens a small dialog: "Create draft schedule? Student: <name> (<id>) · Term:
   <term>. The draft stays hidden from the student until it is marked Ready for Review."
   Buttons: Cancel / Create draft.
2. On success: toast "Draft created for <term>".
3. The empty draft appears immediately:
   - header "Draft · <term> · Last saved by you just now"
   - hours summary: Selected 0 · Allowed · Extra · Remaining (req 73)
   - "No courses yet" + **Add course** (req 71), with a hint to start with mandatory courses
   - an empty weekly calendar
4. Server errors (e.g. "already has a schedule in this term") are shown in the tab.

**API:** `POST /api/students/:studentId/draft-schedule` `{ termId }` (201), then
`GET /api/students/:studentId/draft-schedule?termId=` to load it.

## Req 71: Add a non-mandatory course

**Where:** **Add course** in the Draft schedule tab opens a **picker dialog**; the advisor never
leaves the draft.

**The picker**
- Header: term + **remaining hours** (e.g. "Remaining: 22 h"), updated after every add.
- Search box (course code or name).
- Rows = the eligible courses (req 70), in **Team 3's order**: earlier and current semester first,
  then no fixed semester (electives), then future, each with its progression badge.
- Each row: code, name, credit hours, badge, and **Add**.
- **Offering:** picked automatically, no dropdown. It must list the student's **major** in its
  eligible groups (a shared CSEN+DMET offering matches both). If several do (e.g. one for CSEN 5 and
  one for CSEN 7), prefer the one for the student's semester, then the closest semester.
  If **none** lists the student's major, the row has a **disabled Add** with the reason
  "No offering for <major> this term". (Another major's offering can't be used: Team 3's slot
  picking only offers the student's own major's tutorials and labs, so the course could never be
  completed.)
- **Hours:** a course that doesn't fit the remaining hours has a **disabled Add** with the reason
  ("4 h, only 2 remaining"). When the allowance is used up, a banner says no course can be added
  without approved extra hours.
- Courses **already in the draft** stay listed as **"In draft"** instead of Add.
- Not shown: courses excluded by req 70 and mandatory courses (those go in through req 63).

**After Add:** the dialog **stays open**; the row becomes "In draft", the remaining hours update,
rows that no longer fit are disabled, and a toast says "<code> added". **Done** closes it.

**The draft's course list** (on the Draft tab), one row per course:
- code, name, credit hours
- **Mandatory** / **Elective** badge (mandatory = req 63; elective = the course's type)
- **slot status**, e.g. "Lecture ✓ Tutorial ✗" or "No slots yet"
- actions: **Assign slots** (Team 3, req 76) and **Remove** (req 72; hidden for mandatory courses)

**API:** `GET /api/eligible-courses/:universityId?termId=` (the list), then
`POST /api/students/:studentId/draft-schedule/courses` `{ termId, offeringId }` (201, returns the
course list and the updated hours).

**Backend note:** the course list needs each course's type for the Elective badge;
`listDraftCourses` doesn't return `courseType` yet.

## Req 72: Remove a non-mandatory course

**Where:** only the **Remove** action on the course's row in the draft's course list (not in the
Add-course picker).

**Confirmation, every time:** a small dialog "Remove <code> <name>?". When the course has slots it
adds: "Its N assigned slots (Lecture 1, Tutorial 3) will be released and the seats given back."
Buttons: Cancel / Remove.

**Mandatory courses:** no Remove. Advisors see **Request removal**, which opens Team 5's existing
`RemovalRequestDialog` (req 64) for that course; coordinators see a note "Mandatory: can only be
removed through a removal request".

**After removing**
- toast "<code> removed" (+ "N seats released" when it had slots)
- the hours summary updates (Selected down, Remaining up)
- the course's slots disappear from the weekly calendar
- the course disappears from the list (and can be added again from the picker)

**API:** `DELETE /api/students/:studentId/draft-schedule/courses/:courseId?termId=` (200, returns
`removed.releasedSlots`, the course list and the updated hours).

## Req 73: Credit-hours summary

**Where:** a **card beside the course list** (to its right; it moves below the list on narrow
screens).

**Content:** four labelled numbers + a progress bar filling up to the limit (allowed + extra):
- **Selected** · **Allowed** · **Extra** · **Remaining**
- **Extra** is only shown when it isn't 0.
- The bar's full width is the limit; its fill is Selected.

**Over the limit** (remaining negative):
- the bar turns **red** and Remaining shows the negative number (e.g. "-6")
- a **warning banner** above the course list with the server's text: "Over the limit by 6 hour(s):
  32 selected, 26 allowed (23 + 3 extra)"

**No allowance** for the student's semester (allowed null): show Selected only, with "No allowance
for this semester".

**Updates:** after every add (71) and remove (72), from the hours those calls return; no extra
request needed.

**API:** `GET /api/students/:studentId/draft-schedule/credit-hours?termId=` (also part of the
Resume response, req 74).

## Req 74: Save the draft and continue later

**Header of the Draft tab:**
`Draft · <term> · Last saved by <name> at hh:mm`        **[ Save draft ]**  (and later **Mark ready**, req 80)

Under it, a muted hint: "Changes are saved automatically."

**Save draft** (no validation; allowed while Draft or Reopened):
- the button shows "Saving…" while it runs, then "✓ Saved" for a few seconds
- toast "Draft saved"
- the "Last saved" line updates to "by you at hh:mm"

**Resume** (coming back later):
- **Open where I was:** remember the last term selected for this student (browser storage) and
  reopen it.
- **What's left to do:** a small checklist worked out from the loaded draft, without running
  validation:
  - "N courses have no slots yet" (courses whose slot list is empty)
  - hours: "within the limit" / "over the limit by N"
  - "Mandatory courses: N missing" (Team 5's mandatory list compared with the draft's mandatory courses)

**API:** `POST /api/students/:studentId/draft-schedule/save` `{ termId }` (returns
`lastSavedAt`, `lastSavedBy`); `GET /api/students/:studentId/draft-schedule?termId=` (Resume:
courses with their slots, calendar, hours, preferences, last saved).

## Req 80: Mark Ready for Student Review

**Button:** **Mark ready** in the tab header, next to Save draft. Enabled whenever the schedule is
Draft or Reopened; the server runs the full check (req 79 + course list + hours) when clicked.

**Confirmation dialog:** "Mark ready for student review? <student> will be able to see this
schedule and request slot changes before the advising deadline. You can't edit it unless it is
reopened." Buttons: Cancel / Mark ready.

**Refused:** an **issues panel** above the course list: "Can't mark ready: N issues", one line per
blocking issue (course + problem), each with a link to fix it where there is one (e.g. "Assign
slots" for a missing tutorial, "Add course" for a missing mandatory course). Non-blocking warnings
are listed separately in grey.

**Accepted:**
- toast "Marked Ready for Student Review · student notified"
- header badge **Ready for Student Review**
- the course list and calendar become **read-only** (no Add, Remove, Assign slots, Save, Mark ready)
- any warnings stay visible in a small note

**API:** `POST /api/students/:studentId/draft-schedule/ready` `{ termId }` (200 with `warnings`;
409 with all blocking issues joined into the message).

**Backend note:** the issues panel needs the issues as a list, not one sentence. Without touching the
shared error handler, add a read-only endpoint in `advisingSchedules`, e.g.
`GET /api/students/:studentId/draft-schedule/readiness?termId=` → `{ blocking: [...], warnings: [...] }`
(the same checks as Mark ready, without changing anything). The tab calls it when Mark ready is
refused, or to fill the panel before clicking.

## Req 37: Complete an open whole-schedule swap (normal student)

**Where:** the existing **Swap groups** page (`/schedule/swap-groups`), tab of open requests I
could complete (req 36). Each card gets:
- **Take this swap** button
- "You move: <my group> → <their group>" (no detail about the other student), next to the weekly
  schedule the card already shows

**One confirmation dialog:** "Swap into <group>? Your lecture, tutorial and lab slots will all
change to that group's. Your courses stay the same. This can't be undone (you can make a new swap
request before the deadline)." Cancel / Swap.
- If the student has their **own open request** (the page already loads it, req 38), the dialog
  also says so up front:
  - it wanted this group: "Your own request is fulfilled and will be closed."
  - it wanted other groups: "This also closes your own open request (for <groups>)."
  - the call is then sent with `confirm: true`, so there's no second step.

**After success:**
- toast "Swap completed: you are now in <group>"
- a success card with the new group and its full weekly schedule (from the response)
- the open-requests list and "My requests" refresh (the closed own request shows as Withdrawn with
  its reason)

**Errors (message shown on the card, list refreshed):**
- 409 "just completed or closed by someone else" / "no longer open" → the card disappears
- 403 swap deadline passed → banner on the tab
- 404 → the card disappears ("This request is no longer available")

**API:** `POST /api/swap-requests/:id/complete` (`{ confirm: true }` when the student has their own
open request); returns `schedule` (new group + week), `previousGroup`, `ownRequestClosed`.

## Backend to-do found while planning the UI
- `listDraftCourses` should return each course's `courseType` (Elective badge, req 71).
- A read-only readiness endpoint returning `{ blocking, warnings }` for the issues panel (req 80).

## Reqs 75-78 (Team 3's slots) after req 71

Same screen, same style; the steps follow on from the course list:
- **71 → 76:** in the Add-course picker, a course just added (no slots yet) shows **Assign slots**, which
  closes the picker and opens that course's slot dialog.
- **75:** the slot dialog lists every lecture, tutorial and lab group with its meetings, seats left
  (full groups disabled) and clashes; tutorials and labs under the chosen lecture come first.
- **76:** pick one group of each kind → **Assign slots**. Partial assignments are allowed.
- **Course rows** list each assigned group under the course ("Lecture 1 · Sun 08:15–09:45 · C7.101"),
  with **Change slots** (77) for the course and a remove button per group (78).
- **77:** **Change slots** opens the dialog with the current groups picked; picking another group and
  **Save changes** swaps them (seats move in one step).
- **78:** removing one group asks first: "The seat is given back. <course> stays in the draft without
  its tutorial until you assign one again." The toast repeats the server's warning about the missing part.
- **Adding a missing part** (e.g. the tutorial when only the lecture is assigned): Team 3's change endpoint
  needs at least one slot given up, so the dialog offers **"Give back its slots and pick again"**
  (removes the course's slots, keeps the picks, then **Assign slots** saves them all). Asked Team 3 to
  let a change give up nothing, which would make this one step.
