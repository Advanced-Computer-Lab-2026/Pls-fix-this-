# Test guide: Team 4 draft schedules (reqs 62, 71-80) and swaps (req 37)

Start to finish, with the data from `server/seed/team4.drafts.seed.js`.
Each step: **log in as** → **do** → **expect**.

## 0. Set up

1. From `server/`: `node seed/team4.drafts.seed.js`
   - It only touches its own test data (accounts `t4.*`, courses `TFX …`, term **Winter 2090/2091**);
     running it again resets that data to the start of this guide. `--remove` deletes it.
2. Start the API (`node server.js` in `server/`) and the client (`npm run dev` in `client/`).
3. Every account's password is **`Password1234!`**.

| Account | Who |
|---|---|
| `t4.advisor@guc.edu.eg` | Advisor of the test advising student |
| `t4.advisor2@guc.edu.eg` | Another advisor (not this student's) |
| `t4.coordinator@guc.edu.eg` | Coordinator |
| `t4.advising@student.guc.edu.eg` | **T4 Advising Student**, 99-40001, CSEN semester 5, allowance 30, no mandatory courses |
| `t4.normal1` / `t4.normal2` / `t4.normal3` `@student.guc.edu.eg` | Normal students in groups **L1/T1**, **L1/T2**, **L1/T3** |

What the courses are for (term Winter 2090/2091):

| Course | Hours | Why it's there |
|---|---|---|
| TFX 501 Test Computer Networks | 4 | Lecture 1, Tutorials 1-3 (**Tutorial 3 is full**), Labs 1-2 |
| TFX 502 Test Software Security | 4, **elective** | Its Tutorial 1 **clashes** with TFX 501 Tutorial 1 |
| TFX 503 Test Graduation Project | **28** | Too big once other courses are in |
| TFX 504 Test Computer Graphics | 4 | Offered to **DMET only** this term |

**Opening the draft:** log in as an advisor → **Advising students** → open **T4 Advising Student** → tab
**Draft schedule** → **Term: Winter 2090/2091**. (Coordinator: **Students** → T4 Advising Student → Draft schedule.)

---

## Req 62: Create the draft

| # | Log in as | Do | Expect |
|---|---|---|---|
| 62.1 | t4.advisor | Open the draft tab (above), term Winter 2090/2091 | **Student’s preferences** panel: day off *Thursday*, note *"Mornings please; Thursday off if possible."* Below: **"No draft for Winter 2090/2091 yet"** + **Create draft** |
| 62.2 | t4.advisor | **Create draft** | Dialog **"Create draft schedule?"** with *T4 Advising Student (99-40001)* and the term |
| 62.3 | t4.advisor | **Create draft** in the dialog | Toast **"Draft created for Winter 2090/2091"**. Badge **Draft**, buttons **Save draft** / **Ready for review** (and **Add mandatory courses**, Team 5's req 63: this student has none), *"Last saved by T4 Advisor at …"*, **No courses yet**, Credit hours **0 / 30 / 30** |
| 62.4 | t4.advisor2 | Open the same student's draft tab | Note **"Only T4 Advisor or a coordinator can change this schedule."**, the schedule read-only, **no** Create / Add / Save buttons |
| 62.5 | t4.advising | **My schedule** | The draft is **not** shown yet (hidden until req 80) |

## Req 71: Add a non-mandatory course

| # | Log in as | Do | Expect |
|---|---|---|---|
| 71.1 | t4.advisor | **Add course** | Picker *"30 of 30 credit hours remaining"*. Rows: TFX 502 (*This semester*), TFX 501, TFX 503, TFX 504 (*Later semester*). **TFX 504**: *"No offering for CSEN this term"*, Add disabled |
| 71.2 | t4.advisor | **Add** on TFX 501 | Inside the picker, a green message **"TFX 501 Test Computer Networks added to the draft."** (plus the toast *"TFX 501 added"*, behind the picker until it closes); the row shows **In draft** + **Assign slots**; *"26 of 30 credit hours remaining"* |
| 71.3 | t4.advisor | **Add** on TFX 502 | *"22 of 30 …"*. **TFX 503**: *"28 h, only 22 remaining"*, Add disabled |
| 71.4 | t4.advisor | Search *"501"* | Only TFX 501 listed |
| 71.5 | t4.advisor | **Done** | Courses: **TFX 501** and **TFX 502** (badge **Elective**), both *"No slots yet"*. Checklist: *"2 courses have no slots yet"* |

## Req 73: Credit hours

| # | Log in as | Do | Expect |
|---|---|---|---|
| 73.1 | t4.advisor | Look at **Credit hours** | **8** Selected · **30** Allowed · **22** Remaining, bar about a quarter full (no *Extra*: the student has no paid extra hours) |

## Req 74: Save and continue later

| # | Log in as | Do | Expect |
|---|---|---|---|
| 74.1 | t4.advisor | **Save draft** | Button shows **Saved** for a moment, toast **"Draft saved"**, *"Last saved by T4 Advisor at …"* updates |
| 74.2 | t4.advisor | Reload the page / log out and back in, open the draft again | Same term, same two courses and hours, *"Changes are saved automatically."* |

## Reqs 75-78: Slots (Team 3), straight from the course list

| # | Log in as | Do | Expect |
|---|---|---|---|
| 75.1 | t4.advisor | TFX 501 row → **Assign slots** | Dialog *"TFX 501 · Test Computer Networks"*: Lecture 1 (Sat 08:15–09:45), Tutorials 1-3, Labs 1-2, each with **"N seats left"**; **Tutorial 3: Full** (can't be picked) |
| 76.1 | t4.advisor | Pick **Lecture 1**, **Tutorial 1**, **Lab 1** → **Assign slots** | Toast *"Assigned 3 slot(s) of TFX 501 …"*. The row lists *Lecture 1 · Sat 08:15–09:45*, *Tutorial 1 · Sun 10:00–11:30*, *Lab 1 · Tue 08:15–09:45*; they appear in the weekly grid |
| 76.2 | t4.advisor | TFX 502 row → **Assign slots** | **Tutorial 1** shows a clash with TFX 501 Tutorial 1 |
| 76.3 | t4.advisor | Pick **Lecture 1** + **Tutorial 2** → **Assign slots** | Both assigned; checklist *"Every course has slots"* |
| 77.1 | t4.advisor | TFX 501 → **Change slots**, pick **Tutorial 2** → **Save changes** | Toast *"Changed TFX 501 …"*; the row shows *Tutorial 2 · Mon 11:45–13:15* instead of Tutorial 1 |
| 78.1 | t4.advisor | TFX 501 → **×** next to *Lab 1* | Dialog **"Remove Lab 1 from TFX 501?"** — *"The seat is given back. TFX 501 stays in the draft without its lab…"* |
| 78.2 | t4.advisor | **Remove** | Toast *"Lab 1 removed from TFX 501 · seat given back. TFX 501 now has … but no Lab"*; the **Ready for student review?** panel shows **1 to fix**: under *Slots to assign*, *TFX 501 — Has no Lab assigned* with **Assign** |
| 76.4 | t4.advisor | That **Assign** → pick **Lab 2** → **Save changes** | The missing lab is added (a partly assigned course is completed); the issue disappears |

## Req 72: Remove a non-mandatory course

| # | Log in as | Do | Expect |
|---|---|---|---|
| 72.1 | t4.advisor | TFX 502 row → trash icon | Dialog **"Remove TFX 502 Test Software Security?"** — *"Its 2 assigned slots (Lecture 1 · Tutorial 2) will be released and the seats given back."* |
| 72.2 | t4.advisor | **Remove** | Toast **"TFX 502 removed · 2 seats released"**; the row is gone; Credit hours **4 / 30 / 26** |
| 72.3 | t4.advisor | **Add course** → **Add** TFX 502 again → **Assign slots** → Lecture 1 + Tutorial 2 | It's back (a removed course can be added again) |

## Req 80: Ready for student review

| # | Log in as | Do | Expect |
|---|---|---|---|
| 80.1 | t4.advisor | Before 76.4 (a course missing its lab), click **Ready for review** → dialog **"Mark ready for student review?"** → **Ready for review** | Toast **"Can't mark ready yet: see the issues"**; the panel shows what blocks it; nothing changes |
| 80.2 | t4.advisor | With every course complete, look at the **Ready for student review?** panel | Badge **Ready**, *"Every check passed. Use Ready for review at the top."* |
| 80.3 | t4.advisor | **Ready for review** → dialog **"Mark ready for student review?"** → **Ready for review** | Toast **"Marked Ready for Student Review · student notified"**; notice *"This schedule is Ready for Student Review"*; no Add / Save / Ready for review / Change slots / remove buttons any more |
| 80.4 | t4.advising | Notifications, then **My schedule** | Notification **"Your schedule is ready for review"**; the schedule is now visible (read-only) |
| 80.5 | t4.coordinator | Students → T4 Advising Student → Draft schedule | Badge *Ready for Student Review*, button **Process schedule** (req 81, teammate) |

## Req 37: Complete a whole-schedule swap

| # | Log in as | Do | Expect |
|---|---|---|---|
| 37.1 | t4.normal1 | **Swap groups** → Groups → pick **L1/T2** → **Request a swap** | *"You’re in group L1/T1."*; request created (req 35) |
| 37.2 | t4.normal2 | **Swap groups** → Groups → pick **L1/T3** → **Request a swap** | t4.normal2 now has their **own** open request (for T3) |
| 37.3 | t4.normal2 | Tab **Requests for my group** | Card **"A student in L1/T1"**, *"You move: L1/T2 → L1/T1"*, **Take this swap** (the other student isn't named) |
| 37.4 | t4.normal2 | **Take this swap** | Dialog **"Swap into L1/T1?"** — slots change, courses stay the same, can't be undone, and **"This also closes your own open request (for L1/T3)"** |
| 37.5 | t4.normal2 | **Swap** | Toast + panel **"Swap completed: you’re now in L1/T1"** with the new week and *"Your own open request was closed."*; header *"You’re in group L1/T1."* |
| 37.6 | t4.normal2 | Tab **My requests** | The T3 request is **Withdrawn** with *"Closed automatically: you completed another student's swap request"* |
| 37.7 | t4.normal1 | **Swap groups** and **Notifications** | *"You’re in group L1/T2."*; their request **Completed**; notification *"Your swap request was completed"* |
| 37.8 | t4.normal3 | **Swap groups** → Requests for my group | Nothing to take (nobody wants L1/T3 now) |
| 37.9 | t4.advising | **Swap groups** (if in the menu) | *"Swaps are for normal students"* |

To run it all again from the start: `node seed/team4.drafts.seed.js`.
