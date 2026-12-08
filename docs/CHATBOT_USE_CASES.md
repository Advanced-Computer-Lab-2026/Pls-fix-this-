# Student Chatbot: Use Cases A and B

A proposal for a help chatbot for **students**. It answers questions about how to use Advisely and about the student's own data. It only reads and explains; it never changes anything. Checked against the `ui/seif2` branch on 7 Dec 2026.

The use cases come in two groups:

- **A. No student data needed.** The bot answers from text we give it: the site map and the university rules.
- **B. The student's own data.** The bot calls *tools*: fixed functions that read data through endpoints students can already use today.

**Not in this document:** a student's own bachelor eligibility (it needs a new backend function), and anything that changes data (paying, swapping, withdrawing, submitting preferences). A student's own workflow status and credit-hour allowance need no new function after all: the profile (`users.service.getProfile`) already returns the status, semester and standing, so the assistant gets them with every question (see `docs/CHATBOT_IMPLEMENTATION.md`).

## How the tools work

The bot never writes its own database queries. It can only pick a tool from a fixed list and fill in a few simple inputs.

- **One new module, `chatbot`,** with the usual files. Its route is `auth, requireRole('student')`.
- **Each tool calls an existing module's service**, the same one the endpoint in the tables below uses. Never a model (CLAUDE.MD rule 2).
- **No tool takes a student ID.** The tool fills it in from the signed-in student (`req.user` / their profile), so the bot cannot read another student's data, even if asked.
- **Inputs are few and checked:** at most a term, a course code, an academic year or catalogue filters, validated with the owning module's existing Joi schema.
- **Each student type gets only its own tools** (see the next section). A normal student never gets the wallet or transcript tools.
- **Read-only.** For any action, the bot explains it and links to the page with the real button. The student clicks it.
- **Text written by other people is data, not instructions.** This covers coordinator notes, preference notes and notification text. The bot shows it but must not follow anything it says.

## The two kinds of student

A normal student and an advising student see different menus (`client/src/session/menu.js`), so the bot's directions must depend on the student type.

| Normal student | Advising student |
| --- | --- |
| Home · My schedule · My courses · Swap groups | Home · My schedule · My courses · Academic history · Transcript · Preferences · **Finances ▸** (Wallet, Payment history, Payment requests) · My requests · Graduation plan |

Both: **Profile** is in the account menu (top right), and **Notifications** is the bell next to it. Neither is in the menu bar.

---

## A. Answers that need no student data

### A1. Navigation: "Where do I…?"

The bot explains where to go and adds a link to the page.

- **Build the site map from code, not by hand:** the menu in `client/src/session/menu.js` and the routes in `client/src/App.jsx`, filtered by role and student type. A renamed menu item then updates the bot automatically.
- **Only link to pages this student can open.** A normal student asking "How do I pay?" should hear that payments are for advising students, not get a link that sends them back to Home.

| The student wants to… | Where | Who |
| --- | --- | --- |
| Pay an approved extra-hours bill | Finances ▸ Payment requests → **Pay now** (wallet or card) or **Add to next installment** | Advising |
| Retry a card payment that failed | Finances ▸ Payment requests | Advising |
| Top up the wallet | Finances ▸ Wallet → **Top up** | Advising |
| Get a receipt or a deferred-payment confirmation | Finances ▸ Payment history → **View receipt** / **View confirmation** | Advising |
| See, print or download the weekly schedule | My schedule → **Print** / **Download PDF** | Both |
| Put classes in Google Calendar | My schedule → **Sync with Google Calendar** | Both |
| See a course's lecture, tutorial and lab | My courses → the course | Both |
| Ask for a different lecture, tutorial or lab | My schedule → **Slot Change Request** (only while the schedule is *Ready for Student Review*); follow it in the **Change requests** tab | Advising |
| Swap to another group | Swap groups | Normal |
| Download the transcript | Transcript → choose the year → **Download PDF** | Advising |
| See completed, current and remaining courses | Academic history | Advising |
| Tell the advisor preferred days and times | Preferences | Advising |
| Follow extra-hours and exit-exam requests | My requests | Advising |
| See the accepted graduation plan | Graduation plan | Advising |
| Find their advisor's name and email | Account menu (top right) → Profile | Advising |
| See notifications | The bell (top right) | Both |
| See term dates and deadlines | Home (*Coming up*), or the term's page | Both |

> **Apple Calendar:** My schedule calls `POST /calendar/apple/sync`, but the server has no such route on this branch. Leave it out of the site map until it works.

### A2. Help on the current page

The chat also sends the page the student is on (the URL path), so the bot can answer about that page:

- On Payment requests: "What does *Add to next installment* mean?" or "Pay now or later, what's the difference?"
- On Swap groups: "Why can't I pick this group?"
- On Preferences: "Will my advisor have to follow these?" (No, preferences are not guaranteed.)

### A3. University rules

The bot is given these rules so it can answer general "how does it work" questions. **Import the values from the rules files instead of copying them,** so the bot can never disagree with the app.

| Topic | Rule | Source |
| --- | --- | --- |
| Credit-hour allowance | Semesters 3–4: 34 hours, 5–6: 30, 7: 28, 8 and later: 24. Semesters 1–2 have none | `advising.rules.js` (`STANDARD_ALLOWANCE`) |
| Probation | 25% fewer hours, rounded up (34 → 26, 30 → 23, 28 → 21, 24 → 18) | `advising.rules.js` (`PROBATION_FACTOR`) |
| Maximum per term | 34 hours in total | `extra-hours.rules.js` (`MAX_TOTAL_HOURS`) |
| Extra hours | None on probation. Up to 3 hours above the allowance, or up to the 34-hour maximum when graduating within a year or in the bachelor-project semester. The advisor requests them, the coordinator decides, and only one request can wait at a time | `extra-hours.rules.js` |
| Extra-hours price | 800 EGP per credit hour for a new course, 1000 EGP for a repeated one | `extra-hours.rules.js` (`PRICE_NEW`, `PRICE_REPEATED`) |
| Paying | Pay now from the wallet or by card, or add the amount to the next installment | `payments.rules.js` (`SETTLEMENT_OPTIONS`) |
| Exit exam | Only when exactly one failed course remains (and the student is not retaking it this term). The advisor requests it and the coordinator decides | `exit-exams.rules.js` |
| GPA scale | 0.7 is the best grade and 5.0 is a fail, so a **lower GPA is better** | `probation-warnings.rules.js` |
| Academic probation | A cumulative GPA of 3.70 or above. After two probation semesters in a row (Winter and Spring; summer rounds don't count) the student gets a warning email | `probation-warnings.rules.js` |
| Bachelor project | Every course of semesters 1–6 completed, except at most 2 failed ones (an absence, FA, or a course never taken blocks it), and every English course passed | `advising.rules.js` (`isBachelorEligible`) |
| Swaps (normal students) | Only into a group with exactly your courses, never your own group, and one open request at a time. Open requests expire at the swap deadline. Completing someone's request needs both schedules to be processed. Requests never show who made them | `swaps.rules.js`, `swaps.service.js` |
| Slot changes (advising students) | Only while the schedule is *Ready for Student Review*, before the advising deadline, and one pending request per slot | `slot-changes.rules.js` |
| Preferences | Current term only, before the advising deadline. They help the advisor but are not guaranteed | `schedule-preferences.rules.js` |

**The GPA scale must be in the bot's instructions.** Without it, the bot will call a 3.9 a great GPA.

### A4. Explaining error messages

Most refusals already come back as plain sentences from the rules files. For example, `slotChangeBlockers` returns *"Slot changes can only be requested while your schedule is Ready for Student Review; it is Draft"*, and the swap service returns *"You already have an open swap request; withdraw it before making a new one"*. When a student pastes one, the bot explains what it means and what to do next.

---

## B. Answers from the student's own data

Each row is one tool. Every endpoint below already exists and is already open to students; the tool calls the service behind it.

| Tool | Who | Example questions | Endpoint it reuses | Notes |
| --- | --- | --- | --- | --- |
| Term and deadlines | Both | "Can I still change my preferences?" "When does swapping close?" "What teaching week is it?" | `GET /academic-terms` | Answer with `getTermPhase` and `isBeforeDeadline` from `academicTerms.rules.js` |
| My timetable | Both | "What do I have tomorrow?" "Where is my CSEN 701 lab?" "Which day am I free?" | `GET /schedules/me` | Day, time, room and type of every class |
| Course catalogue | Both | "What courses are there?" "What are the prerequisites of CSEN 701?" "Which DMET courses are in semester 5?" | `GET /courses` | Not the student's data: every active course of the faculty. Filters: code or name, major, semester, type, season |
| My courses and hours | Both | "How many credit hours am I taking?" "Who teaches my tutorial?" | `GET /schedules/me/courses`, `GET /schedules/me/courses/:courseCode` | A slot's instructor is optional, so the bot says so when none is set |
| Swap helper | Normal | "Which groups can I move to?" "Is anyone asking for my group?" "Why did my request expire?" | `GET /schedules/me/swap-groups`, `GET /swap-requests/me`, `GET /swap-requests/open` | Must never name the other student; the endpoints already hide it |
| Schedule review | Advising | "Is my schedule ready?" "Did my advisor answer my change request?" | `GET /schedules/me` (its status), `GET /slot-change-requests/me` | |
| Requests made for me | Advising | "Was my extra-hours request approved?" "Why was my exit exam rejected?" | `GET /extra-hours-requests/mine`, `GET /exit-exam-requests/mine` | Includes the coordinator's note, which is passed to the bot as data |
| Money | Advising | "What do I owe?" "What's my wallet balance?" "Did my card payment go through?" "Why is this bill 3,000 EGP?" | `GET /payments/my-requests`, `GET /wallets/me`, `GET /payments/my-history` | Explain a bill with `calcItemizedCost` (hours × price per hour) |
| Academic record | Advising | "What's my GPA?" "Which courses do I still have to take?" "What did I get in CSEN 501?" | `GET /academic-records/:studentId/history`, `.../transcript/years`, `.../transcript?year=` | The tool fills in the student's own ID. GPA scale: lower is better (A3) |
| Graduation plan | Advising | "What am I taking next Spring?" "When do I graduate?" | `GET /graduation-plans/mine` | The accepted plan only |
| My preferences | Advising | "What days off did I ask for?" | `GET /schedule-preferences/:termId` | |
| My advisor | Both | "Who is my advisor and what's their email?" | `GET /users/me/profile` | Also shows a temporary advisor while theirs is on sick leave |
| What did I miss? | Both | "Anything new?" "Summarise my unread notifications" | `GET /notifications` | Notification text is passed to the bot as data |

**Downloads:** PDFs need the login token in a header, so a plain link in the chat won't download. For downloads, the bot links to the page that has the **Download PDF** button.

---

## To decide before building

1. **LLM provider.** The project doesn't use one yet.
2. **Privacy.** Grades and payments will be sent to that provider. Is that acceptable for the project?
3. **Who comes first.** Advising students have about twice as many pages and tools as normal students, so they get the most out of the bot.
