# Test guide: Teams 3 & 4, Sprint 1 and Sprint 2 (one full scenario)

Data: `server/seed/teams34.scenario.seed.js`. Each step: **log in as** → **do** → **expect**.
Follow the parts in order: later parts use what earlier parts made. If something goes wrong, rerun the seed:
it resets the whole scenario.

| Part | Team | Sprint | Requirements |
|---|---|---|---|
| A. Terms, courses, CSV | 3 | 1 | 16, 17, 18, 19, 20, 21, 128 |
| B. Offerings and slots | 3 | 1 / 2 | 22, 23, 25, 26, **24** |
| C. Publish, templates, assign | 4 | 1 | 27, 28, 29, 30 |
| D. A normal student's schedule | 4 | 1 | 31, 32, 33, 34, 49 |
| E. Swaps | 4 | 2 | 35, 36, 37, 38, 39 |
| F. Advising draft | 4 + 3 | 2 | 62, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80 |
| G. Slot changes | 4 + 3 | 2 | 40, 41, 42, 43, 44, 45, 46, 47, 48 |
| H. Process and reopen | 4 | 2 | 81, 82 |

## 0. Set up

1. From `server/`: `node seed/teams34.scenario.seed.js`
   - It only touches its own data: accounts `t34.*`, instructors `t34.*`, courses `SCN …`, and the terms of
     the years **2093/2094** and **2094/2095**. Anything you create in those terms or with `SCN` codes during
     the test is wiped too when you rerun it. `--remove` deletes it all.
2. Start the API (`node server.js` in `server/`) and the client (`npm run dev` in `client/`).
3. Every password is **`Password1234!`**.

| Account | Who |
|---|---|
| `t34.admin@guc.edu.eg` | Administrator |
| `t34.coordinator@guc.edu.eg` | Coordinator |
| `t34.advisor@guc.edu.eg` | Advisor of **advising1** and **advising2** |
| `t34.advisor2@guc.edu.eg` | Advisor of **advising3** |
| `t34.normal1` / `normal2` / `normal3` `@student.guc.edu.eg` | Normal, CSEN 5, already in groups **L1/T1**, **L1/T2**, **L1/T3** |
| `t34.normal4` / `normal5` / `normal6` | Normal, CSEN 3, **no schedule yet** (you assign them in part C) |
| `t34.dmet` | Normal, **DMET** 3, no schedule |
| `t34.advising1` (99-34001) | Advising, CSEN 5, allowance 30, **no schedule** (you build it in part F) |
| `t34.advising2` (99-34002) | Advising, schedule already **Ready for Student Review** (parts G and H) |
| `t34.advising3` (99-34003) | Advising, Ready for Student Review, **already asked for one slot change**; advisor is advisor2 |

Instructors: **Dr. T34 Lecturer** (lectures) and **Eng. T34 Teaching Assistant** (tutorials and labs).

The term everything happens in is **Winter 2094/2095**. **Winter 2093/2094** is "last year" (part B copies from it).

| Course | Offered in Winter 2094/2095 | Used in |
|---|---|---|
| SCN 101 Programming Basics, SCN 102 Data Structures (needs SCN 101) | not offered | A |
| SCN 201 Databases (2/2/2) | **not offered yet**: you create it | B |
| SCN 211 Operating Systems, SCN 212 Computer Architecture | **draft** offerings for CSEN 3 | C |
| SCN 301 Compilers, SCN 302 Machine Learning | only in **Winter 2093/2094** | B (req 24) |
| SCN 401, SCN 402 | published, CSEN 5 template **L1** with **T1–T3** | D, E |
| SCN 501 Computer Networks (6 h) | Lecture 1; Tutorials 1–3 (**Tutorial 3 full**); Labs 1–2 | F, G |
| SCN 502 Software Security (4 h, **elective**) | Its Tutorial 1 **clashes** with SCN 501 Tutorial 1 | F, G |
| SCN 220 Signals and Systems | **draft** offering for DMET 9 | A (req 20 only) |
| SCN 503 Graduation Project (**28 h**: 14 + 14) | too big once other courses are in | F |
| SCN 504 Computer Graphics | **DMET only** this term | F |

---

## A. Terms, courses and CSV import (Team 3, Sprint 1)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 16.1 | t34.admin | **Terms** | *Winter 2093/2094* and *Winter 2094/2095* are listed |
| 16.2 | t34.admin | **New term**: 2094/2095, **Spring**, start 2095-02-10, end 2095-06-30, teaching 2095-02-15 → 2095-06-10, registration 2095-01-20 → 2095-02-05, advising deadline **2095-06-20**, swap deadline 2095-02-25 → Save | Refused: **"advisingDeadline must not be after teachingEndDate"**, nothing saved |
| 16.3 | t34.admin | Same, advising deadline **2095-02-20** → Save | *Spring 2094/2095* listed with its phase |
| 17.1 | t34.admin | Open Spring 2094/2095 → change the swap deadline to 2095-02-27 → Save | Saved; the list and details show the new date |
| 18.1 | t34.admin | **Courses → New course**: SCN 120, *Scenario Discrete Maths*, core, MET, recommended for DMET 7, Winter, hours **2/2/0**, prerequisite **SCN 101** | Created with **4** credit hours (calculated); SCN 101 shown as its prerequisite |
| 18.2 | t34.admin | New course with code **SCN 101** | **"Course SCN 101 already exists"** |
| 19.1 | t34.admin | Courses: search **"scn"**, filter type *elective*, season *Winter* | Only matching SCN courses (e.g. SCN 302, SCN 502); clicking a row opens its details |
| 20.1 | t34.admin | Edit **SCN 220** (it has an upcoming draft offering): change lecture hours from 2 to **4** → Save | Not saved yet: *"The new hours of SCN 220 don't match its offering in Winter 2094/2095. Adjust it to the new hours first…"*, with the way to **adjust the offering** (it needs a 2nd weekly lecture) |
| 20.2 | t34.admin | Adjust the offering as offered (add the 2nd lecture meeting at a free time), then save the course again | Saved; credit hours recalculated to **6** (4 + 2). Only edit SCN 220 here: an edit always recalculates credit hours from the hours, so editing the SCN 50x courses changes the numbers part F expects |
| 21.1 | t34.admin | Delete **SCN 101** → confirm | **"SCN 101 deleted"**, removed from the prerequisites of **SCN 102** and **SCN 120** |
| 128.1 | t34.admin | **Courses → Import** → paste `server/seed/teams34/courses-one-bad-row.csv` → check | **1 row has problems** (row 3, *SCN612X*: code format, type, season, hours…); nothing imported |
| 128.2 | t34.admin | Import `server/seed/teams34/courses-valid.csv` → check, then **Import** | Dry run: **created SCN 601, SCN 602**, **updated SCN 101** (back again, since 21.1 deleted it); Import saves them |

## B. Offerings and slots (Team 3: Sprint 1, then req 24 from Sprint 2)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 22.1 | t34.admin | **Offerings** → term *Winter 2094/2095* → **New offering**: course **SCN 201**; groups **CSEN 3** and **DMET 3**; instructors **Dr. T34 Lecturer** and **Eng. T34 Teaching Assistant**. In step 4 | **ⓘ How this step works** explains the steps. CSEN 3's groups are already filled in from SCN 211 (a core course of the same students): lecture group 1 with **CSEN groups 1–2**. In the **DMET** tab, Quick setup: *Lecture group 1 has 1 tutorial group* → **DMET group 3** |
| 22.2 | t34.admin | Place every meeting by clicking an empty time (meeting, instructor, room): Lecture 1 **Sat 08:15**, room **S34.SAT1** | Refused before saving: *Room "S34.SAT1" already occupied by "SCN 501 Lecture 1"* and **Place** is disabled |
| 22.3 | t34.admin | Place instead: Lecture 1 Tue 13:45 C7.301 (Lecturer); CSEN Tutorial 1 Sat 08:15 C7.302, Lab 1 Sat 10:00 C7.L1, Tutorial 2 Sat 11:45 C7.303, Lab 2 Sat 13:45 C7.L2; DMET Tutorial 3 Sat 15:45 C7.304, Lab 3 Thu 15:45 C7.L3 (all TA) → **Create offering** | Created, listed as **draft** with 7 slots |
| 22.4 | t34.admin | (The same-groups rule) Start another New offering: **SCN 220**, group **CSEN 3** only, with just **one** tutorial group (remove Group 2) → Create | Refused: *SCN 220 must have the same tutorial/lab groups as CSEN semester 3 (set by SCN 211): 1-2. Missing: 2.* Core courses of a semester must have exactly the same lecture groups and tutorial groups; an elective would only get a warning |
| 23.1 | t34.admin | Open the SCN 201 offering | Course, term, groups, instructors, every slot with capacity and **0 assigned** |
| 25.1 | t34.admin | CSEN **Tutorial 1** → change it → pick **Sunday 15:45–17:15** from the safe times → Save | Saved; details show the new time (a busy time isn't offered) |
| 26.1 | t34.admin | Delete DMET **Lab 3**, then DMET **Tutorial 3**, then CSEN **Lab 2** → confirm each | All three gone |
| 26.2 | t34.admin | Delete **Lab 1** (now its only lab) | Refused: *"SCN 201 has 2 lab hours, so its offering needs at least one Lab slot…"* |
| 26.3 | t34.admin | Delete the **SCN 501** offering | Refused (**409**): its slots *"still have assigned students"* |
| 26.4 | t34.admin | Delete the **SCN 201** offering → confirm | Deleted with its slots |
| 24.1 | t34.admin | Offerings, term *Winter 2094/2095* → **Copy from a previous term** → copy into *Winter 2094/2095*, from *Winter 2093/2094* | Preview: **2 offerings** (SCN 301, SCN 302), **1 with a room conflict** (SCN 301 Lecture 1, room S34.WED1, same time as SCN 502 Tutorial 2) |
| 24.2 | t34.admin | Confirm the copy | SCN 301 and SCN 302 appear in Winter 2094/2095 as **draft** with their slots, 0 assigned |
| 24.3 | t34.admin | Copy again | Both **skipped** (already offered in the term) |
| T316 | t34.coordinator | Open `/admin/courses` directly | Redirected; no admin menu items |

## C. Publish, templates and assigning students (Team 4, Sprint 1)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 27.1 | t34.admin | Offerings, Winter 2094/2095: **publish SCN 211** and **SCN 212** | Badges turn **Published** |
| 27.2 | t34.admin | Unpublish **SCN 401** | Blocked: **"Cannot unpublish: 3 schedule(s) use this offering"** |
| 28.1 | t34.coordinator | **Templates** → new lecture group: Winter 2094/2095, CSEN, semester **3**, group 1 | Only published CSEN 3 slots offered: SCN 211 and SCN 212 (lectures, tutorials 1–2) |
| 28.2 | t34.coordinator | Pick **SCN 211 Lecture 1** + **SCN 212 Lecture 1** → save | Lecture group **L1** created; timetable preview fills |
| 28.3 | t34.coordinator | New tutorial group in L1 with **SCN 211 Tutorial 2** + **SCN 212 Tutorial 2** | Refused: *"SCN 211 Tutorial 2 (Mon 10:00-11:30) clashes with SCN 212 Tutorial 2"* |
| 28.4 | t34.coordinator | Tutorial group **T1** with **SCN 211 Tutorial 2** + **SCN 212 Tutorial 1** → save | Created (Draft) |
| 30.1 | t34.coordinator | **Assign students** → L1/T1 (still Draft) → t34.normal4 | Refused: *"Group L1/T1 is still a draft; publish it before assigning students"* |
| 29.1 | t34.coordinator | Edit T1: replace SCN 211 Tutorial 2 with **Tutorial 1**, then **publish** it | Saved; status **Published** |
| 30.2 | t34.coordinator | Assign **t34.normal4** and **t34.normal5** to L1/T1 | Both get a **Processed** schedule; the group's student count is 2 |
| 30.3 | t34.coordinator | Assign **t34.normal6** | Refused: *"Not enough seats: SCN 212 Tutorial 1 … has 0 left"* (it has 2 seats) |
| 30.4 | t34.coordinator | Assign **t34.dmet** | Refused: *"99-34017 is in DMET, but the group is for CSEN"* |
| T415 | t34.normal4 | Open `/templates` directly | Redirected |

## D. A normal student's schedule (Team 4, Sprint 1)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 31.1 | t34.normal1 | **My schedule** | Week grid, group **L1/T1**: SCN 401 and SCN 402 lectures (Sat) and Tutorials 1 (Sun), with code, name, type, time, room |
| 31.2 | t34.coordinator | **Students** → T34 Normal One → Schedule | Same grid |
| 31.3 | t34.advising1 | **My schedule** | *"Your schedule isn't ready yet"* (no schedule) |
| 31.4 | t34.normal4 | **My schedule** | The schedule you assigned in 30.2 (SCN 211 / SCN 212) |
| 32.1 | t34.normal1 | **My courses** | SCN 401 and SCN 402, 4 credit hours each, total 8 |
| 33.1 | t34.normal1 | Click SCN 401 | Its Lecture 1 and Tutorial 1: days, times, rooms |
| 34.1 | t34.normal1 | **Swap groups** → Groups | *"You're in group L1/T1"*; other groups **L1/T2**, **L1/T3**, each with its full timetable |
| 49.1 | t34.normal1 | My schedule → **Download PDF**, then **Print** | PDF saved; print preview shows only the schedule |

## E. Swaps (Team 4, Sprint 2)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 35.1 | t34.normal1 | Swap groups → pick **L1/T2** → **Request a swap** | Request created (Open) |
| 38.1 | t34.normal1 | Tab **My requests** | The request: L1/T1 → L1/T2, **Open** |
| 39.1 | t34.normal3 | Request a swap to **L1/T1**, then **My requests** → **Withdraw** | The request becomes **Withdrawn** |
| 36.1 | t34.normal3 | Tab **Requests for my group** | Nothing to take (nobody wants L1/T3) |
| 36.2 | t34.normal2 | Request a swap to **L1/T3** (their own), then tab **Requests for my group** | Card *"A student in L1/T1"*, *"You move: L1/T2 → L1/T1"*, **Take this swap** (the other student isn't named) |
| 37.1 | t34.normal2 | **Take this swap** | Dialog **"Swap into L1/T1?"** including *"This also closes your own open request (for L1/T3)"* |
| 37.2 | t34.normal2 | **Swap** | **"Swap completed: you're now in L1/T1"**; their T3 request is **Withdrawn**, *"Closed automatically…"* |
| 37.3 | t34.normal1 | Swap groups, Notifications | *"You're in group L1/T2"*; request **Completed**; notification *"Your swap request was completed"* |

## F. The advising draft (Team 4 reqs 62, 71–74, 80; Team 3 reqs 70, 75–79)

Open it: log in as **t34.advisor** → **Advising students** → **T34 Advising One** → tab **Draft schedule** →
term **Winter 2094/2095**. (On the shared database the picker also lists real catalogue courses; only the SCN ones matter here.)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 62.1 | t34.advisor | Open the draft tab | **Student's preferences**: day off *Thursday*, *"Mornings please; Thursday off if possible."*; **"No draft for Winter 2094/2095 yet"** + **Create draft** |
| 62.2 | t34.advisor | **Create draft** → confirm | Toast **"Draft created for Winter 2094/2095"**, badge **Draft**, **No courses yet**, Credit hours **0 / 30 / 30** |
| 62.3 | t34.advisor2 | Go to `/advising/99-34001?tab=schedule`, term Winter 2094/2095 | Read-only: *"Only T34 Advisor or a coordinator can change this schedule."* |
| 70.1 | t34.advisor | **Add course** | Eligible: **SCN 502** (*This semester*), SCN 501, SCN 503, SCN 504 (*Later semester*); **SCN 504**: *"No offering for CSEN this term"*, Add disabled |
| 71.1 | t34.advisor | **Add** SCN 501 | Green message in the picker **"SCN 501 Scenario Computer Networks added to the draft."** (+ toast); *"24 of 30 credit hours remaining"* |
| 71.2 | t34.advisor | **Add** SCN 502 | *"20 of 30 …"*; **SCN 503**: *"28 h, only 20 remaining"*, Add disabled |
| 73.1 | t34.advisor | **Done**, look at **Credit hours** | **10** Selected · **30** Allowed · **20** Remaining |
| 79.1 | t34.advisor | **Ready for student review?** panel | Blocking: SCN 501 and SCN 502 have no Lecture / Tutorial (/ Lab) assigned |
| 74.1 | t34.advisor | **Save draft**, then reload the page | Toast **"Draft saved"**; after reload the same 2 courses and hours |
| 75.1 | t34.advisor | SCN 501 → **Assign slots** | Lecture 1, Tutorials 1–3, Labs 1–2 with seats left; **Tutorial 3: Full** |
| 76.1 | t34.advisor | Pick Lecture 1, **Tutorial 1**, **Lab 1** → Assign | *"Assigned 3 slot(s) of SCN 501"*; they appear in the week |
| 75.2 | t34.advisor | SCN 502 → Assign slots | **Tutorial 1** shows a clash with SCN 501 Tutorial 1 |
| 76.2 | t34.advisor | Pick Lecture 1 + **Tutorial 2** → Assign | Both assigned |
| 77.1 | t34.advisor | SCN 501 → **Change slots** → Tutorial 2 → Save | SCN 501 now has *Tutorial 2 · Mon 11:45–13:15* |
| 78.1 | t34.advisor | SCN 501 → **×** next to *Lab 1* → Remove | *"Lab 1 removed from SCN 501 · seat given back…"*; panel: *SCN 501 — Has no Lab assigned* |
| 80.1 | t34.advisor | **Ready for review** → confirm | **"Can't mark ready yet: see the issues"**; nothing changes |
| 76.3 | t34.advisor | The issue's **Assign** → **Lab 2** → Save | The issue disappears |
| 72.1 | t34.advisor | SCN 502 → trash → **Remove** | **"SCN 502 removed · 2 seats released"**; Credit hours **6 / 30 / 24** |
| 72.2 | t34.advisor | Add SCN 502 again, assign Lecture 1 + Tutorial 2 | Back in the draft |
| 80.2 | t34.advisor | **Ready for review** → confirm | **"Marked Ready for Student Review · student notified"**; read-only now |
| 80.3 | t34.advising1 | Notifications, **My schedule** | *"Your schedule is ready for review"*; the schedule is visible |

## G. Slot changes (Team 4 reqs 40–42; Team 3 reqs 43–48)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 40.1 | t34.advising2 | **My schedule** | *"Your schedule is ready for you to review"*; SCN 501 Lecture 1 / Tutorial 1 / Lab 1, SCN 502 Lecture 1 / Tutorial 2 |
| 40.2 | t34.advising2 | **Slot Change Request** → click the **Sunday 10:00 card, SCN 501 Tutorial 1** (not the Saturday lecture: SCN 501 has only one lecture, so a lecture request has no alternative in 47.1) → (optional) click a free time *Prefer here* → note *"Monday please"* → **Send request** | **"Request sent to your advisor"**; tab **Change requests** opens, showing *SCN 501 · Tutorial 1* |
| 40.3 | t34.advising2 | Same for **SCN 501 Lab 1** | A second request |
| 40.4 | t34.advisor | Notifications | A notification about the new slot-change request |
| 41.1 | t34.advising2 | Tab **Change requests** | Both requests, **Pending** |
| 42.1 | t34.advising2 | The **Lab 1** request → **Withdraw** | **"Request withdrawn"**; status **Withdrawn** |
| 43.1 | t34.advisor | **Slot changes** | Only **T34 Advising Two**'s requests (advising3 belongs to advisor2) |
| 43.2 | t34.coordinator | **Slot changes** | Requests from **both** advising2 and advising3 |
| 44.1 | t34.coordinator | Search **99-34003** | Only advising3's request |
| 45.1 | t34.coordinator | Filter **Status: Pending**, **Course: SCN 501**, Advisor, dates | Matching requests only (the withdrawn one disappears with Pending) |
| 46.1 | t34.advisor | Open advising2's **Tutorial 1** request | Student, course, current slot, preference note, submitted date; *"Waiting for your decision."* |
| 47.1 | t34.advisor | **Compare alternatives** | Current Tutorial 1 next to **Tutorial 2** (seats left) and **Tutorial 3** (**full**), plus the student's week |
| 81.1 | t34.advisor | Before deciding: advising2's draft tab → **Process schedule** | Blocked: *"1 slot-change request(s) are still pending; approve or reject them first"* |
| 48.1 | t34.advisor | Back on the request: pick **Tutorial 2** → **Approve**, note *"Moved you"* | **"Approved: the student was moved"** |
| 48.2 | t34.advising2 | Notifications, My schedule | Notification about the approval; SCN 501 now **Tutorial 2** |
| 48.3 | t34.advisor2 | Slot changes → advising3's request → **Reject** with a note | Rejected; advising3 is notified |

## H. Process and reopen (Team 4, Sprint 2)

| # | Log in as | Do | Expect |
|---|---|---|---|
| 81.2 | t34.advisor | Advising students → T34 Advising Two → Draft schedule → **Process schedule** | Status **Processed**; advising2 gets *"Your schedule is final"* |
| 81.3 | t34.advising2 | My schedule | Final schedule, PDF available; **no** Slot Change Request button |
| 82.1 | t34.advisor | Same page → **Reopen** → reason *"Student wants to add an elective"* | Status back to **Draft** with the reason; advising2 notified *"Your schedule was reopened"* |
| 82.2 | t34.advisor | — | Draft editable again (Add course, Save draft, Ready for review) |

To run it all again from the start: `node seed/teams34.scenario.seed.js`.
