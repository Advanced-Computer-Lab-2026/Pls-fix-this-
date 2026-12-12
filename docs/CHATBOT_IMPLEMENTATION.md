# Student Chatbot: Implementation

How the students' help assistant is built: its structure, every feature, how to run and test it, and the decisions behind it. The use cases it implements are in `docs/CHATBOT_USE_CASES.md`. Kept up to date after every implementation step (see the change log at the end).

**Status (8 Dec 2026):** the code is complete and tested, with a fake model and a fake knowledge-base search. The packages are installed, and the real LangChain agent builds with every tool. The real model (OpenRouter) and Chroma have **not** been run yet: `OPENROUTER_API_KEY` and `CHATBOT_MODEL` still have to be set (see [Setup and running](#6-setup-and-running)).

## 1. Overview

A chat widget on every student page. Students ask how to do something on Advisely ("How do I pay?"), or about their own data ("What do I have tomorrow?", "What's my GPA?"). The assistant answers in the student's language (English, Arabic or Franco-Arabic), and adds buttons to the pages it mentions.

| Piece | What we use |
| --- | --- |
| Agent (model + tool loop) | **LangChain.js v1** (`createAgent` from `langchain`) |
| Chat model | **OpenRouter** through `@langchain/openrouter` (`ChatOpenRouter`); the model is chosen with `CHATBOT_MODEL` |
| Knowledge-base search (RAG) | **Chroma** (`chromadb` client and its `chroma run` server) |
| Embeddings | **transformers.js** (`@huggingface/transformers`), running the local model `Xenova/multilingual-e5-small` |

**The ground rules:**

- **The model never acts.** It never pays, swaps, submits, withdraws or changes anything; it tells the student which page and button to use. Since 12 Dec 2026 it can **prepare** two things, a study-room booking and (advising students) a message to their advisor: they appear on a card, and only the student's click on the card's button, after an inline "are you sure?", carries them out, once (4.11).
- **No queries written by the model.** It can only pick one of 23 fixed tools. Each tool calls an existing module's service.
- **No tool takes a student ID.** The signed-in student is bound into the tools by the server, so a student can never read someone else's data, even by asking.
- **Student data never goes into Chroma.** Chroma holds only the knowledge base (how the website and the rules work).
- **Links are checked.** An answer can only link to pages the student is allowed to open; any other link is removed before it reaches them.
- **Only Advisely questions.** Guardrails (LangChain agent middleware, section 4.8) refuse coding, math problems, what a course teaches, study help, other GUC matters and anything else before the model runs. They also hide email addresses other than the student's advisor's.

## 2. Architecture

The chatbot is a normal feature module (`server/src/modules/chatbot/`) inside the existing server, not a separate service. Its tools call the other modules' services in the same process, with the user that `auth` already found. A separate service would have to call our REST API and pass the student's token along. Keeping it in the server also follows the CLAUDE.MD rule that modules talk only through services.

```text
ChatWidget (client, students only)
  │  POST /api/chatbot/messages/stream  { message, pagePath, chatId? }   (chatId: this tab's chat, 4.6)
  │  ◄── NDJSON: a line per step (searching, thinking, a tool) while it works, then the answer (4.1)
  ▼
chatbot.routes   auth → requireRole('student') → rate limit (10/min per student) → validate
  ▼
chatbot.controller → chatbot.service.sendMessage
   1. users.service.getProfile          → student type, semester, standing, schedule status, advisor
   2. the tab's chat (chatId)           → its last 10 messages go to the model; no chatId → a new chat
   3. knowledge/retriever               → up to 5 knowledge-base entries for this student type (Chroma + BM25, see 4.4)
                                          (stream: step "searching")
   4. agent/systemPrompt                → instructions + student facts + their pages + rules + entries
   5. agent/agent.runAgent              → LangChain createAgent with the guardrail middleware (4.8):
                                          (stream: step "thinking"; each tool: step "tool" + its activity,
                                          then "thinking" again)
         topic guard (before)   → rules, then a one-word ALLOW/BLOCK model check; BLOCK → the refusal, no model run
         the model calls tools until it can answer; the email guard hides addresses in tool results and answers
         answer guard (after)   → an answer that is code becomes the refusal
         tools/*.tools.js  →  schedules / swaps / slot-changes / extra-hours / exit-exams /
                              payments / wallet / academic-records / graduation_plans /
                              schedule-preferences / notifications / academicTerms /
                              plan_recovery / room-bookings / conversations services
         a proposing tool  →  actions/ checks it with its module and saves a ChatbotAction
                              (nothing booked or sent) + a card for the widget (4.11)
   6. chatbot.rules.extractLinks        → keeps only links to pages this student may open
   7. save the question and the answer  → { reply, links, cards }

The card's button (the student's click, after an inline confirm)
  │  POST /api/chatbot/actions/:actionId/confirm  { body? }
  ▼
chatbot.service.confirmAction → actions/index.confirmAction
   claim it (proposed → running, once) → room-bookings.createBooking / conversations.openConversation + sendMessage
   → done | failed → the outcome line added to the chat  → { card, message }
```

**Robustness:**

- LangChain, Chroma and transformers.js are loaded **on first use** (dynamic `import()`), so the API starts even where they aren't installed; the chatbot then answers 503.
- If Chroma is stopped or the index is missing, the assistant answers **without** the knowledge base, logs why, and doesn't retry Chroma for a minute.
- Every model or tool failure becomes a clear message: 429 busy, 502 couldn't answer, 503 not set up, 504 too slow.

## 3. Folder structure

```text
server/
├── scripts/
│   ├── chroma.js                        `npm run chroma`: starts the Chroma server (see section 8 for why not chromadb's own command); `npm run dev` (`dev.js`) starts it too
│   ├── chatbot-index.js                 builds the Chroma knowledge base from knowledge/kb/*.md
│   ├── chatbot-eval.js                  asks the real model 51 questions and checks tools, links, words and guardrail refusals (manual, paid)
│   ├── chatbot-eval.questions.json      the questions, with what each answer must do
│   ├── chatbot-guard-eval.js            `npm run chatbot:guard-eval`: the topic guard alone on labelled questions (manual, paid; --rules-only is free)
│   ├── chatbot-guard-eval.questions.json  134 questions labelled allow / block (+ the team's 40)
│   ├── retrieval-bench.js               `npm run chatbot:bench`: how well the KB search finds the right entries (offline, free)
│   └── retrieval-bench/
│       ├── metrics.js                   pure: question checks, scoring, summaries, McNemar comparison
│       ├── embeddings.js                the production embedding functions, cached in server/.bench-cache/ (git-ignored)
│       ├── variants.js                  the retrieval setups compared (B0 = production today, E1–E11, C…, FINAL)
│       ├── ranking.js                   pure: normalisation, glossary, BM25, fusion, MMR, choosing the entries
│       ├── overlays/                    extra questions phrasings tested in experiment E10 (manual, synthetic)
│       ├── queries.dev.json             192 labelled questions to compare and tune setups
│       ├── queries.test.json            92 held-out questions, run once at the end
│       └── queries.team.json            the team's own questions (template), added to the test set
├── tests/
│   ├── chatbot.rules.test.js            pure rules (no DB): tools/pages per type, links, facts, KB format, menu sync
│   ├── chatbot.kb.test.js               every knowledge-base entry is valid (no DB, no Chroma)
│   ├── chatbot.retrieval-bench.test.js  the benchmark's logic, and its questions valid against the real KB (no DB, no model)
│   ├── chatbot.ranking.test.js          the hybrid knowledge-base search, with Chroma replaced
│   ├── chatbot.guardrails.test.js       the guard rules, the topic check, and the middlewares in a real createAgent with fake models
│   ├── chatbot.tools.test.js            each tool against Timeplex_test with the real services
│   ├── chatbot.api.test.js              /api/chatbot end to end with a fake agent
│   ├── chatbot.actions.rules.test.js    the room views, proposal cards and states, outcome lines, history notes (no DB)
│   └── chatbot.actions.api.test.js      proposing, confirming once, a taken room, discarding, expiry, the edited message
└── src/
    ├── config/chatbot.js                the chat model, the topic-check model, the embedding model and the Chroma client (lazy, 503 when missing)
    ├── routes.js                        + router.use('/chatbot', chatbotRoutes)
    ├── core/utils/ndjson.js             openNdjson(res) and streamHandler: a response sent line by line (generic, no GUC logic)
    ├── core/middleware/errorHandler.js  + errorResponse(err), so a stream's error line says what errorHandler would
    └── modules/chatbot/
        ├── chatbot.routes.js            auth, student only, rate limit, validate
        ├── chatbot.validation.js        message (1–1000 chars), pagePath, chatId; the :chatId param
        ├── chatbot.controller.js        thin: sendMessage, streamMessage, getChat, deleteChat
        ├── chatbot.service.js           the manager: steps 1–7 above, reporting its steps through onStep
        ├── chatbot.rules.js             pure logic: tools/pages per type, tool activities, links, terms, facts, guard rules and refusals, trimming, KB format
        ├── chatbot.model.js             ChatbotChat: one per browser tab, 50 messages, deleted 30 days after the last
        ├── chatbotAction.model.js       ChatbotAction: a booking, message or calendar event the assistant prepared, until the student confirms it (4.11, 4.12)
        ├── actions/
        │   ├── index.js                 the actions manager: proposeAction, confirmAction (once), dismissAction, findActions
        │   ├── roomBooking.action.js    prepare = room-bookings checkBooking; execute = createBooking
        │   ├── advisorMessage.action.js prepare = conversations checkAdvisorChat; execute = openConversation + sendMessage
        │   └── calendarEvent.action.js  prepare = calendar-sync checkNewEvent; execute = addEvent (4.12)
        ├── agent/
        │   ├── agent.js                 runs LangChain's createAgent with limits and the guardrails; setAgentForTests
        │   ├── guardrails.js            the middlewares: topic guard (+ its prompt), email guard (piiMiddleware), answer guard
        │   └── systemPrompt.js          the instructions for one question
        ├── tools/
        │   ├── index.js                 ALL_TOOLS, toolsFor(studentType), withProgress, withCards, runTool, toLangChainTools
        │   ├── common.js                NO_INPUT schema, settle() for tools made of several parts, withCard()
        │   ├── terms.tools.js           get_terms
        │   ├── schedule.tools.js        get_my_timetable, get_my_courses, get_course_details
        │   ├── catalogue.tools.js       get_course_catalogue
        │   ├── swaps.tools.js           get_swap_options
        │   ├── requests.tools.js        get_my_slot_changes, get_my_requests
        │   ├── finances.tools.js        get_payment_requests, get_payment_history, get_wallet
        │   ├── academic.tools.js        get_academic_history, get_transcript, get_graduation_plan, get_my_preferences
        │   ├── account.tools.js         get_notifications
        │   ├── livingPlan.tools.js      get_living_plan, what_if_living_plan, preview_living_plan_path (+ their cards)
        │   ├── rooms.tools.js           find_free_rooms, get_my_room_bookings, propose_room_booking (+ its card)
        │   ├── messages.tools.js        draft_advisor_message (+ its card)
        │   ├── calendar.tools.js        get_my_google_calendar, propose_calendar_event (+ its card) (4.12)
        │   └── exams.tools.js           get_my_exam_timetable, propose_exams_to_calendar, get_my_exam_clashes,
        │                                get_exam_clash_options, propose_exam_clash_choice, propose_exam_clash_withdraw (4.13)
        └── knowledge/
            ├── sitePages.js             the student pages: path, label, where, audience, what's there
            ├── universityRules.js       rules summary for the prompt + values for {{NAME}} placeholders
            ├── kbEntries.js             loadKbEntries(): kb/*.md read, checked, placeholders filled, ids (indexer + benchmark)
            ├── retriever.js             retrieveKnowledge(question, studentType, { previousQuestion }); hybrid search; test hooks
            ├── ranking.js               pure: Arabic normalisation, the Franco/Egyptian glossary, BM25, fusion, choosing entries
            └── kb/
                ├── common.md            17 entries for every student
                ├── advising.md          37 entries for advising students
                └── normal.md            9 entries for normal students

client/src/
├── components/chatbot/
│   ├── ChatWidget.jsx                   the launcher button and the side panel; the Thinking Orbs while waiting
│   ├── ChatMessage.jsx                  one message: Markdown, its cards, buttons to the linked pages
│   ├── ChatMarkdown.jsx                 answers as Markdown: ask pills, sortable tables, chart and Mermaid blocks
│   ├── ChatActionsContext.js            ask(question), busy, onNavigate for everything clickable in an answer
│   ├── ChatChart.jsx                    ```chart blocks as SVG (bar, line, progress), tooltips, table view
│   ├── chartSpec.js                     parseChartSpec, niceTicks (pure)
│   ├── MermaidDiagram.jsx               ```mermaid blocks, mermaid loaded on first use, "%% ask" nodes
│   ├── LivingPlanCard.jsx               the Live plan card (current, preview, what-if), from the page's parts
│   ├── ActionCard.jsx                   a prepared study-room booking or message to the advisor, with its button and inline confirm (4.11)
│   ├── ActionCard.test.jsx              10 tests: nothing happens before "Yes", the edited text is sent, done / failed / expired
│   ├── ChatAnswers.test.jsx             clickable answers and the Live plan card
│   ├── useChat.js                       load / send (streamed, keeps the steps) / new chat
│   ├── chatSteps.js                     each step and tool activity → its orb animation and words (plain JS, checked by the server's tests)
│   ├── useShownStep.js                  which step is on screen: each one at least 0.8 s
│   ├── chatbot.css                      tokens only (dark mode works); full screen on phones; hidden when printing
│   └── ChatWidget.test.jsx              10 component tests
├── pages/graduation-plans/livingPlanParts.jsx  the Live plan's parts and state (useLivingPlan, useWhatIf), shared by the page and the card
├── components/layout/AppShell.jsx       mounts <ChatWidget> for students only
├── components/ui/Icon.jsx               + chat and send icons
└── lib/api.js                           + api.stream(path, body, onEvent): reads an NDJSON answer (tests: lib/api.test.js)
```

The module follows the six-file convention. The `agent/`, `tools/` and `knowledge/` subfolders have the same precedent as `student_list` (subfolders) and `courseOfferings` (nine files); each file still has one job.

## 4. Features

### 4.1 The endpoint

| Method and path | Body | Answer |
| --- | --- | --- |
| `POST /api/chatbot/messages` | `{ message, pagePath?, chatId? }` | `{ reply, links: [{ label, to }], cards: [{ type, variant, … }], chatId }` (`cards`: 4.9) |
| `POST /api/chatbot/messages/stream` | the same | NDJSON (`application/x-ndjson`): one line per step, then the same answer (below). **The widget uses this one.** |
| `GET /api/chatbot/chats/:chatId` | none | `{ messages: [{ role, content, links, cards, createdAt }] }`; 404 when the chat is gone or not the student's |
| `DELETE /api/chatbot/chats/:chatId` | none | 204 ("New chat"), also when the chat is already gone |
| `POST /api/chatbot/actions/:actionId/confirm` | `{ body? }` (a message edited on the card) | `{ card, message }`: the card's new state (`done`, or `failed` with the module's reason) and the outcome line added to the chat (4.11). 404 for another student's action; 409 when it was already done, discarded or expired |
| `POST /api/chatbot/actions/:actionId/dismiss` | none | `{ card }` with status `dismissed` ("Not now", "Discard"); 409 as above |

- Students only (`auth`, `requireRole('student')`); 401 without a token, 403 for staff.
- `message` is 1–1000 characters. `pagePath` must start with `/`; it only tells the assistant which page is on screen and grants nothing. `chatId` (body or path) must be an id (24 hex characters), else 400.
- **Rate limit:** 10 questions a minute per student (`MESSAGES_PER_MINUTE`), counted per account (not per IP, so students behind the campus network don't share it). Both question routes share the count. Over it: 429. The count is kept in memory, like the other rate limits.

**The streamed answer.** One JSON object per line, written as soon as it is known, so the widget can say what the assistant is doing:

```text
{"type":"step","step":"searching"}                    the knowledge-base search starts
{"type":"step","step":"thinking"}                     the agent starts (topic check, then the model)
{"type":"step","step":"tool","activity":"schedule"}   a tool starts
{"type":"step","step":"thinking"}                     no tool is running any more: the model again
{"type":"done","reply":"…","links":[…],"cards":[…],"chatId":"…"}  the answer, exactly as the JSON route gives it
{"type":"error","status":504,"message":"…"}           a failure after the first line (instead of done)
```

- **Why NDJSON over `fetch`, not Server-Sent Events:** `EventSource` can only `GET` and cannot send our `Authorization` header (the access token lives in memory).
- **Activities, not tool names:** `TOOL_ACTIVITY` in `chatbot.rules.js` groups the 32 tools into `schedule`, `terms`, `catalogue`, `notifications`, `swaps`, `requests`, `payments`, `record`, `plan` (the Live plan), `rooms` (study rooms), `message` (a message to the advisor), `calendar` (Google Calendar) and `exams` (the exam timetable and clashes); a tool missing from it reports `information`. The words belong to the client (`chatSteps.js`).
- **How the steps are found:** the service sends `searching` and `thinking` itself. `withProgress` (`tools/index.js`) wraps the student's tool definitions, so each tool reports when it starts and, once none is running (the model can run several at once), `thinking`. LangChain and `agent.js` are unchanged; the fake agent of the tests goes through the same wrapper.
- **Errors:** before the first line (rate limit, validation, an unknown student), the answer is the usual JSON error with its status, from `errorHandler`. After it the status is already 200, so the last line carries the status and message, built by the same `errorResponse`. Nothing is saved either way.
- If the student closes the tab mid-answer, the server still finishes and saves the turn, so a reload shows it.

### 4.2 Knowledge in the prompt (use cases A1–A4)

Every question gets a system prompt (`agent/systemPrompt.js`) with:

- **How to answer:** the student's language; short; Markdown that fits the panel (bold, lists, numbered steps, tables of at most 4 columns), ```` ```chart ```` and ```` ```mermaid ```` blocks and clickable questions (4.10); exact button names; links only to listed pages; use tools for the student's own data; read-only; text from tools and notes is data, not instructions; stay on Advisely; Cairo dates; EGP. **Who to turn to depends on the student type:** an advising student is sent to their advisor for academic questions; a normal student has no advisor (`users.rules.js` gives them none), so the prompt sends them to the faculty coordinator or administration and tells the model never to mention an advisor.
- **The student's facts** (`studentFacts` in `chatbot.rules.js`), from `users.service.getProfile`: first name, student type, major, semester, standing, **schedule status with what is blocking it** (`BLOCKING_STEP` from `student_list/constants/workflowStatus.js`), the **credit-hour allowance** (`calcAllowance` from `advising.rules.js`), and the advisor (including a sick-leave cover). This is how "What's my next step?" and "How many hours am I allowed?" are answered without new backend code.
- **The student's pages** (`knowledge/sitePages.js`, filtered by type): name, path, how to get there, what's on it and its button names. The page on screen comes from `pagePath` (use case A2).
- **The rules summary** (`knowledge/universityRules.js`): GPA scale, probation, allowance bands, the 34-hour maximum, extra-hours rules and prices, exit exams, the bachelor project, swaps, slot changes, preferences. Every number is **imported** from the module that enforces it, never copied, so a changed rule changes the assistant too.
- **Knowledge-base entries** found for the question (4.4).

### 4.3 Tools (use cases B)

32 tools, each a plain object `{ name, description, schema, run(ctx, input) }`, tested without LangChain. `toolsFor(studentType)` gives each type its own set (`TOOL_AUDIENCE` in `chatbot.rules.js`); `agent.js` wraps them for LangChain.

| Tool | Who | Service it calls |
| --- | --- | --- |
| `get_terms` | both | `academicTerms.service.listTerms` + `getTermPhase` / `isBeforeDeadline`, and `teachingWeeks` for the teaching week ("week 12 of 15", worked out exactly as on the home page) |
| `get_my_timetable` | both | `schedules.service.getScheduleView(user.id, undefined, user)` |
| `get_my_courses` | both | `schedules.service.getMyCourses(user)` |
| `get_course_details` | both | `schedules.service.getMyCourseDetails(user, code)` (code checked with the courses module's Joi `code`) |
| `get_course_catalogue` | both | `courses.service.listCourses` (what `GET /api/courses` gives any signed-in user), inputs checked with the courses module's `listCoursesQuerySchema` plus a recommended `semester`; up to 25 matches with details (credit hours, type, majors and semesters, seasons, prerequisite codes), more as one line each, at most 120 (`catalogueAnswer` in `chatbot.rules.js`) |
| `get_notifications` | both | `notifications.service.getNotifications(user.id)` (latest 15, optional unread only) |
| `get_swap_options` | normal | `schedules.service.getMySwapGroups`, `swaps.service.listMySwapRequests` / `listOpenSwapRequests` |
| `get_my_slot_changes` | advising | `slot-changes.service.listMySlotChangeRequests` |
| `get_my_requests` | advising | `extra-hours.service.listMyRequests` + `exit-exams.service.listMyRequests` |
| `get_payment_requests` | advising | `payments.service.getMyPaymentRequests` |
| `get_payment_history` | advising | `payments.service.getStudentPaymentHistory` |
| `get_wallet` | advising | `wallet.service.getMyWalletHistory(user.id)` |
| `get_academic_history` | advising | `academic-records.service.getAcademicHistory(user, profile.studentId)` |
| `get_transcript` | advising | `listAttendedYears` / `getTranscript(user, profile.studentId, year)` (latest year by default) |
| `get_graduation_plan` | advising | `graduation_plans.service.getMyAcceptedPlan` |
| `get_my_preferences` | advising | `schedule-preferences.service.getMyPreferences(user, currentTermId)` |
| `get_living_plan` | advising | `plan_recovery.service.getMyRecovery(user)`; + a Live plan card (4.9), none with `explain: true` |
| `what_if_living_plan` | advising | `plan_recovery.service.whatIfMyRecovery` (+ `getMyRecovery` as the baseline), input checked with that module's `whatIfSchema`; + a what-if card |
| `preview_living_plan_path` | advising | `plan_recovery.service.previewMyRecovery`, input checked with that module's `choicesSchema`; the student's own picks are kept for the courses left out; + a preview card, none with `explain: true` |
| `find_free_rooms` | both | `room-bookings.service.getOptions` (bookable days, slots, buildings, limits), and with a date and slot `getAvailability`, shortened by `freeRoomsForModel` (free room codes by part and floor, counts, blockers) |
| `get_my_room_bookings` | both | `room-bookings.service.listMyBookings` (upcoming), as `myBookingsForModel` |
| `propose_room_booking` | both | input checked with room-bookings' `createSchema`, then `checkBooking` (everything a booking checks, nothing saved); saves a proposal + a booking card (4.11). Its `classmateIds` is the only input that names other people, as on the Book a room page (a test enforces it) |
| `draft_advisor_message` | advising | the model writes the message; checked with conversations' `messageSchema`, then `checkAdvisorChat` (the conversation is not opened); saves a proposal + a draft card (4.11) |
| `get_my_google_calendar` | both | `calendar-sync.service.listMyEvents(userId, { from, to })`, input checked with that module's `eventsRangeSchema`: the student's main Google calendar and "GUC Schedule", at most 31 days, title/time/place/calendar only (4.12) |
| `propose_calendar_event` | both | a one-time event, input checked with calendar-sync's `newEventSchema`, then `checkNewEvent` (connected, a day not over, end after start; Google is not called); saves a proposal + an event card (4.12) |
| `get_my_exam_timetable` | both | `exams.service.getTimetable(user, { termId })` of the current term, as `examTimetableForModel` (course, kind, day, time, the clash note; no ids) (4.13) |
| `propose_exams_to_calendar` | both | the timetable's published exams from today on (`pickExamRows`, filters `kinds`, `courseCodes` checked with `examsToCalendarSchema`), turned into events by `examRowsToEvents`, then calendar-sync `checkNewEvents`; saves a proposal + one card for all of them (4.13) |
| `get_my_exam_clashes` | advising | `exams.service.listCases(user, { status })`, as `examClashesForModel` (4.13) |
| `get_exam_clash_options` | advising | the clash found by `{ kind, courseCode }` (`findClashByCourse`), then `exams.service.getCase` → its options as `clashOptionsForModel` (`moveCourses`, valid, blockers, warnings) (4.13) |
| `propose_exam_clash_choice` | advising | the option found by `moveCourses` (`planByMovedCourses`); saves a proposal + a choice card; confirming calls `exams.service.chooseOption` (4.13) |
| `propose_exam_clash_withdraw` | advising | the clash found by `{ kind, courseCode }`; saves a proposal + a withdraw card; confirming calls `exams.service.withdrawChoice` (4.13) |

**What every tool result goes through** (`runTool` and `chatbot.rules.js`):

- **`compactResult`:** documents become plain JSON. Ids (`_id`, `id`, `…Id`), email addresses and secrets are dropped. Lists are cut (25 items by default; a tool can allow more, e.g. 80 for remaining courses) and the cut is stated ("…and 12 more"). The whole result stays under about 12,000 characters.
- **`inEGP`** (finance tools only): the payments and wallet modules store **piasters**, so `balance`, `amount`, `totalAmount`, `pricePerHour`, `subtotal` and `balanceAfter` become `…EGP` fields in pounds. The extra-hours module already prices in pounds, so `get_my_requests` is left alone.
- **Errors:** a service's `AppError` reaches the model as `{ error: message }`, so it can explain it ("your schedule isn't ready yet"). An unexpected error is logged and shown to the model only as "could not be loaded". Tools made of several parts (`settle`) keep the parts that worked.

### 4.4 Knowledge base and RAG (Chroma)

- **Source:** 64 entries in `knowledge/kb/*.md` (format in section 5), rewritten from `docs/advising_student_knowledge_base.md`. Every page, button and rule in them was checked against the code on 7 Dec 2026 (16 corrections, e.g. `/my-schedule` → `/schedule`, no `/my-advisor` page, no Outlook sync, payments on Finances ▸ Payment requests), plus new entries: wallet top-up, home and deadlines, sick-leave cover, grades (F/FF/FA), password reset details, dark mode, the course catalogue (students have no catalogue page; the assistant reads it with `get_course_catalogue`), and the whole normal-student file.
- **Index** (`npm run chatbot:index`): validates every entry, fills the placeholders, embeds title + questions + text with the local model **one entry at a time** (in a batch, the quantized model shifts each vector slightly with its neighbours), and **replaces** the `advisely-kb` collection (cosine distance). Metadata per entry: `title`, `audience`, `pages`, `source`.
- **Search** (`retrieveKnowledge`, hybrid, chosen by measurement in `docs/CHATBOT_RETRIEVAL_EVAL.md`):
  1. The text searched is the question. When the question is shorter than 6 words (`FOLLOW_UP_MAX_WORDS`), the student's previous question goes in front ("can I download it?"). Then the English words of the **glossary** (`knowledge/ranking.js`) are added for Franco and Egyptian-Arabic words ("ezay adfa3" adds "how pay").
  2. **Meaning:** Chroma gives the cosine similarity of every entry **of the student's type** (`where: { audience: { $in: [studentType, 'both'] } }`).
  3. **Words:** BM25 scores the same entries, read from `kb/*.md` once per process (`loadKbEntries`), with normalised Arabic and light stemming.
  4. Both are scaled to 0..1 and combined: 0.7 meaning + 0.3 words (`KB_DENSE_WEIGHT`).
  5. Up to 5 entries (`KB_MAX_RESULTS`), only those within 0.04 cosine of the best one (`KB_MARGIN`): a clear best match goes alone, close ones go together.
  - **Without Chroma** it searches by words alone (top `KB_WORDS_ONLY_RESULTS` = 3) and leaves Chroma alone for a minute. Only when `kb/*.md` can't be read does it return nothing.
  - Measured: an answering entry reaches the prompt for 98.4% of the held-out test questions (84.6% with the old top-3 dense search). `npm run chatbot:bench -- --variants=B0,FINAL --parity` checks that the live retriever returns exactly what the benchmark measures.

### 4.5 Links

The model writes `[Payment requests](/payment-requests)`. `extractLinks` keeps a link only if its path is one of the student's linkable pages (exact path, or a pattern like `/schedule/courses/:courseCode`). Pages that need an id the assistant never sees (a bill, a receipt, a term) are never linked. Kept links become buttons; every other link becomes plain text.

**Questions to click** are the one exception: `[label](#ask "question")` stays in the reply as written (the question cut to 200 characters, `MAX_ASK_LENGTH`), and the widget makes it a button that sends the question (4.10).

### 4.6 Chats and history

**A chat belongs to one browser tab.** The assistant only remembers the questions of the same chat: never those of another tab, another device, or a teammate signed in as the same student.

- **Stored:** one `ChatbotChat` (collection `chatbotchats`) per chat. It holds up to 50 messages, sends the last 10 to the model, and is deleted by a TTL index 30 days after its last message.
- **Starting and continuing:**
  - A question without `chatId` starts a new chat, and the answer carries its `chatId`.
  - A question with the `chatId` continues that chat, with its last 10 messages as history. The knowledge-base search gets that chat's previous question.
  - An unknown `chatId` (expired, deleted, or another student's) also starts a new chat. A tab left open keeps working, and nobody reads someone else's chat.
- **"New chat"** deletes the tab's chat; the next question starts a new one.
- A question that fails (429, 503…) saves nothing.
- **Why:** until 9 Dec 2026 there was one conversation per student. A question asked in another tab went into the history and changed answers ("where can i find this info" was answered about a graduation-plan question that never appeared in the student's widget).
- The older `chatconversations` collection had a unique index on `student`, which would refuse a second chat. It is no longer read, and its documents expire through their own TTL. No migration was needed.

### 4.7 The widget

`ChatWidget` is mounted by `AppShell` for students only:

- A round button in the bottom-right corner opens the panel. **Since 11 Dec 2026 the panel is a side panel:** the full height of the window on the right, over the page (the page keeps its width), `clamp(380px, 34vw, 520px)` wide, so tables, charts and Live plan cards fit. The launcher hides while it is open; the header's close button or Escape closes it, and focus goes back to the launcher. **Since 12 Dec 2026 a press anywhere outside the panel also closes it**, and focus then stays where the student pressed. A press inside counts even in something the panel opened elsewhere in the page (the panel marks its own presses with `onPointerDownCapture`, which React bubbles through portals), and presses on toasts are ignored. On a phone the panel is full screen.
- The header shows **VOTA** with **Voice of the Advisely** under it; the note under the question box says "VOTA never changes anything by itself — it needs your confirmation before any action."
- The tab's chat id is kept in `sessionStorage` (`advisely.chatbot.chatId`). A reload brings the chat back; a new tab starts empty.
- The chat loads once, when the panel first opens, and only if the tab already has one. A question sent while it loads is kept. If the chat is gone (404), the panel starts empty, with no error.
- "New chat" (top right, once there are messages) empties the panel and forgets the id at once. The server copy is deleted in the background.
- An empty chat shows four suggested questions for the student's type (an advising student's include "I failed a course. Will I still graduate on time?").
- Enter sends, Shift+Enter starts a new line, Escape closes.
- A failed question shows the server's message, and the text goes back into the box.
- Answers show buttons to the linked pages. On a phone, following one closes the panel.
- The widget uses only design tokens, so dark mode works, and it is hidden when printing (so it never ends up on a printed schedule).
- **While an answer is on its way,** the assistant's bubble shows a [Thinking Orbs](https://libraries.dev/orbs) animation (`thinking-orbs`, 20 px) and words for the step it is on, from the streamed route (4.1):

  | Step | Animation | Words |
  | --- | --- | --- |
  | searching | `searching` | Searching the help pages… |
  | thinking | `solving` | Thinking… |
  | tool: schedule / terms | `working` | Checking your schedule… / Checking the term dates… |
  | tool: catalogue / requests | `connecting` | Looking up courses… / Checking your requests… |
  | tool: notifications | `listening` | Reading your notifications… |
  | tool: swaps | `shaping` | Looking for swap options… |
  | tool: payments / record | `weaving` | Checking your payments… / Reading your academic record… |
  | tool: plan (the Live plan) | `shaping` | Working out your graduation path… |
  | tool: rooms | `searching` | Checking the study rooms… |
  | tool: message | `weaving` | Writing your message… |
  | tool: calendar | `connecting` | Checking your Google Calendar… |
  | tool: exams | `searching` | Checking your exams… |
  | tool: anything else | `working` | Checking your information… |

  - A tool never shows "Thinking…" or the thinking animation (a test checks it).
  - Tools read the database in about 100 ms, so `useShownStep` keeps each step on screen **at least 0.8 s** and catches up one step at a time, skipping a "Thinking…" that another step already follows. The answer replaces the bubble at once.
  - The animation is `aria-hidden`: the words beside it are what screen readers get.
  - `theme="auto"` follows the `data-theme` on `<html>` (`lib/theme.js`), so the dots are dark on light and light on dark. With reduced motion the animation holds still, and it pauses when off screen or in a hidden tab (built into the package).
- **Closed while waiting:** if the student closes the panel before the answer comes, the launcher shows the same animation in light dots (`theme="dark"`, on the accent colour in both appearances) instead of the chat icon, with the label "Open the assistant (still answering)".
- The Send button's spinner and the "Loading your conversation…" spinner are unchanged.

### 4.8 Guardrails

The assistant answers only about Advisely. That is enforced by three **LangChain agent middlewares** (`agent/guardrails.js`), which `runAgent` passes to `createAgent({ middleware })` for every question. LangChain 1.6 has no ready-made topic filter, so the topic and answer guards are custom middlewares (`createMiddleware`), and the email guard is LangChain's built-in `piiMiddleware`.

**What is allowed and refused** (decided with the team on 9 Dec 2026):

| Allowed | Refused |
| --- | --- |
| How to use any Advisely page, button or feature, and what its statuses and terms mean | Coding of any kind: writing, fixing or explaining code, algorithms, SQL |
| The student's own data: profile, timetable, courses, grades, GPA, requests, bills, terms, deadlines, the teaching week | Math problems: equations, calculus, arithmetic, statistics |
| **GPA and credit-hour math on their own record** ("what GPA do I need to leave probation?") | **What a course teaches:** content, syllabus, course material |
| **Course catalogue facts:** codes, credit hours, prerequisites, recommended semester, seasons, course lists; whether they can take a course | General study help and exam tips |
| The advisor, and who to contact | GUC matters Advisely doesn't handle (buses, campus, events, clubs) |
| **Study rooms** (free rooms, booking one, their bookings) and **writing or sending a message to their advisor** (since 12 Dec 2026); **their own Google Calendar** (what's on it, whether they're free, adding an event; since 12 Dec 2026, 4.12) | Everything else (general knowledge, poems, translation, writing other than a message to the advisor, other students' data) |
| Greetings, thanks, "what can you do?", follow-ups to an Advisely turn | |

**The three guards:**

1. **Topic guard** (`beforeAgent`, can jump to the end). It reads the student's message, plus the previous question and answer for follow-ups.
   - **Rules first.** `obviousOffTopic` in `chatbot.rules.js` refuses clear code (code blocks, `def f(`, "write a Python function", "ekteb code", "اكتب كود") and clear math ("solve 2x + 5 = 17", "12*7", "حل المعادلة"). These need no model call.
     - The rules never refuse a message containing a study or website word (GPA, credit hours, course, OTP, payment, معدل…), nor dates, times or course codes: the model check reads those.
   - **Then the model check.** `classifyTopic` asks the same OpenRouter model, with `TOPIC_GUARD_PROMPT`, for one word, ALLOW or BLOCK. It runs at temperature 0 with **reasoning turned off** (`reasoning: { effort: 'none' }`). The model is `getGuardModel()` in `config/chatbot.js`.
   - **BLOCK** ends the run with the refusal (`topicRefusal`): no answer model and no tool runs.
   - The refusal is in Arabic for Arabic letters, else in English. It lists only the student type's own features and never mentions an advisor to a normal student.
   - **Fail open:** if the check fails or answers neither word, the question goes through, a warning is logged, and the system prompt's own "only Advisely" rule still applies.
2. **Email guard:** the built-in `piiMiddleware('email', { strategy: 'redact' })`.
   - It works on tool results and answers, with a detector that keeps the student's assigned advisor's address. So "what's my advisor's email?" still works, and any other address becomes `[REDACTED_EMAIL]`.
   - Tool results also drop every key containing "email" (`compactResult`).
3. **Answer guard** (`afterAgent`): if the answer contains code (`looksLikeCode`: a code block or two code lines), it is replaced by the refusal. Since 11 Dec 2026, ```` ```chart ```` and ```` ```mermaid ```` blocks are not code (4.10): they are set aside before the check. Any other fence is still code, and so is a Mermaid block with a `click`, `href` or `callback` line. When a guard answers, the answer has no cards.

`runAgent` returns `guardrail: 'topic' | 'answer' | null`, which the eval scripts print. The student's reply shape doesn't change. A refused question is saved in the conversation like any other.

**Cost and speed:** the model check is one extra short call per question that the rules don't refuse. It takes a median of 0.6 s (p95 0.9 s) and costs about 0.005 US cents (some 500 input tokens and a 1-token answer at $0.10 per million). A refused question never reaches the answer model, so it costs less than before.

**Measured** (`npm run chatbot:guard-eval`, 9 Dec 2026, `openai/gpt-6-luna`, 174 questions: 134 labelled questions + the team's 40):

| Set | Allowed questions refused | Off-topic questions let through |
| --- | --- | --- |
| Questions the prompt was fixed on | 0 / 50 | 0 / 54 |
| The team's 40 | 1 / 39 | 0 / 1 |
| 30 held-out questions (written before the prompt fix) | 0 / 20 | 0 / 10 |

- **Who decided:** the rules refused 14 questions and the model check decided 160. No answer was unusable.
- **Before the fix,** the first prompt refused 10 allowed questions out of 144. They were definitions ("what is an exit exam?"), the student ID, course codes and planning, the teaching week and a Franco follow-up. The prompt now names them, and says to refuse only what is clearly outside Advisely.
- **The remaining wrong refusal** is the team's "what is the schedule of CSEN 501 · Data Base I course ?". It was allowed in the run before, so the check is not fully repeatable even at temperature 0. The student would have to ask again in other words.

**End to end** (`npm run chatbot:eval`, 9 Dec 2026, the same throwaway database as the 8 Dec runs): **63 of 67** answers passed.

- **Refused as they should be:** all 14 refusals expected. These were the coding questions (English, Franco), the math questions (English, Arabic), "What will I learn in CSEN 701?", the poem, another student's grades, and room booking.
- **Not refused, as expected:** GPA math and catalogue facts were answered.
- **Two answers failed because of the guardrails, and were fixed:** "What's my next step? Why isn't my schedule final?" and #40 stopped with "could not finish".
  - The middleware hooks count toward LangGraph's step limit, and the old limit of 12 left room for one tool round instead of five.
  - With the new limit (26), both were answered again, with 4 and 2 tools, re-checked with `--only`.
- **A wrong refusal, still open:** the topic check refused "what are the courses in the whole university system" (a normal student's catalogue question). It refused it twice in a row, so it is consistent.
- **#4 (recommend electives)** fails as before the guardrails: it is a system-prompt issue, not a guard one.

### 4.9 The Live plan in the chat (11 Dec 2026)

When a student fails, drops or doesn't take a course of their accepted graduation plan, the **Live plan** (`modules/plan_recovery/`) works out every place each affected course can go instead and recommends one. The assistant now uses it: "I failed CSEN 601, what do I do?" is answered with **the engine's path, never one the model makes up.**

- **Three read-only tools** (`tools/livingPlan.tools.js`, advising students only): `get_living_plan`, `what_if_living_plan` and `preview_living_plan_path` (4.3). They call `plan_recovery.service` only, as every module talks to another.
- **Two copies of each result:**
  - **The model** reads a short view, `livingPlanForModel` in `chatbot.rules.js`: the status, each affected course with its reason, grade and options (term, kind, graduation semester, on time, recommended, extra-hours fee, courses moved later), both graduation terms and the warnings. It leaves out the term-by-term grid, so it stays small.
  - **The widget** gets the whole plan-recovery response as a **card**, the same data the Live plan page gets from `/api/plan-recovery/mine`. A tool attaches it with `withCard` (`tools/common.js`, a symbol key, so it never reaches the model's JSON). `withCards` (`tools/index.js`) collects the cards of one question, `dedupeCards` keeps the last of each kind (at most 3), and the answer carries them as `cards`. They are saved with the assistant's message, as a record of what that answer showed, like its text.
- **The prompt** (advising students only) says when to call each tool, to recommend only the tool's paths, and never to claim to have saved anything. When it shows the plan, the model keeps its own words to two or three sentences (on time or not, and that the cards go through each course), because the cards carry the details.
- **Explaining the picks (12 Dec 2026):** `get_living_plan` and `preview_living_plan_path` take `explain: true` when the student only asks about picks already on their card ("Explain these picks", "Why is X placed in Y?"). The model gets the same `livingPlanForModel` view, but **no new card is attached**, so the answer is words only: one opening line, then one bullet per course (where it goes and why, from the tool's reasons), and one line for anything that needs the advisor. The prompt gives this format.
- **The card** (`client/src/components/chatbot/LivingPlanCard.jsx`) tells the path **one subject at a time** (12 Dec 2026), with the Live plan page's own state and what-if panel (`client/src/pages/graduation-plans/livingPlanParts.jsx`; the page looks and works as before):
  - a row of steps on top, then a card for where graduation lands (accepted plan → your path, on time or N semesters later);
  - one card per affected course ("Course 1 of 3"): our pick, why, and the other options to tap;
  - the final path: the courses on a small timeline, "Continue with this path" and "Undo my choice";
  - "What if a course doesn't go well?" (`WhatIfPanel`, inline) on the on-track card and the what-if card.
- **The link to the Live plan page is a page pill**, not a button on the card: `withToolPages` (`chatbot.rules.js`, `TOOL_PAGES`) adds it to the links of any answer that used one of the three tools (`explain` answers too), after the links the model wrote, only if the student may open the page. The widget does the same from the card (`CARD_PAGES` in `ChatMessage.jsx`) for answers saved before the server did. Only the Live plan tools have a `TOOL_PAGES` entry: the booking and message cards (4.11) keep their own links, shown once the action is done.
- **Everything on the card is clicked, not typed, and never goes through the model:**
  - picking an option calls `POST /api/plan-recovery/mine/preview`, and the card updates at once;
  - ticking courses under "what if" calls `POST /api/plan-recovery/mine/what-if`;
  - **saving** asks first ("Save this path and tell your Advisor? Your accepted plan stays as it is."), then calls `PUT /api/plan-recovery/mine`, which saves the picks and notifies the advisor, exactly as on the page.
  - The state behind this is shared with the page: `useLivingPlan` and `useWhatIf` in `livingPlanParts.jsx`.
- **Clicks that need words** send a normal question: the ✨ button on a course card ("Ask VOTA why CSEN 601 goes there") and "Explain these picks". The model answers them with `explain: true`.
- A card from an earlier visit (reloaded with the chat) says "From earlier in this chat" and has "Load it again" (`GET /plan-recovery/mine`).

### 4.10 Answers to click: Markdown, tables, charts and diagrams (11 Dec 2026)

Answers are **Markdown** now (`ChatMarkdown.jsx`, `react-markdown` + `remark-gfm`; raw HTML and images are never rendered). On top of it:

| The model writes | The widget shows | Clicking it |
| --- | --- | --- |
| `[label](#ask "question")` | a small pill with a sparkle | sends the question as the student's next message |
| a Markdown table | a table that scrolls sideways when wide | a header sorts by that column (numbers or text, no model call); a row holding an ask pill sends its question |
| a ```` ```chart ```` block of JSON: `{ type: bar \| line \| progress, title, labels, series: [{ name, values }], unit?, max?, ask? }` | an SVG chart (`ChatChart.jsx`), checked first by `parseChartSpec` (`chartSpec.js`): at most 24 labels and 4 series, numbers from zero up | hover or focus shows the values; a bar or point with an `ask` question sends it; "Show the numbers" switches to a table |
| a ```` ```mermaid ```` block (a top-down flowchart, a timeline or a gantt chart), with `%% ask B: question` lines | the diagram (`MermaidDiagram.jsx`), at its natural size (a wide one scrolls) | a node with an ask line sends its question |
| `[Page](/path)` | a link inside the app (and the pill under the answer, as before) | opens the page |

- **One way to ask:** every clickable part calls `ask(question)` from `ChatActionsContext`, which sends it like typed text, so it goes through the guardrails and the rate limit. All of them wait while an answer is on its way.
- **Chart colours:** four categorical slots (`--chart-1`…`--chart-4` in `chatbot.css`, light and dark), checked with the data-viz palette validator against the panel's surfaces (adjacent pairs: colour-blind ΔE ≥ 11, normal vision ΔE ≥ 21). Three of the light ones are below 3:1 contrast on white, so every chart has its numbers in a tooltip, a legend and "Show the numbers". Text never takes a series colour.
- **Mermaid** is about 1 MB, so it is loaded the first time a diagram appears (its own chunks; the main bundle doesn't include it). It runs with `securityLevel: 'strict'`. Node clicks come from the `%% ask` comment lines, never from Mermaid's own `click` (which the answer guard refuses).
- **Typing never redraws a diagram:** the Markdown components are one constant set, and `ask` and `onNavigate` come from the context, stable for the widget's life.
- `maxTokens` for the answer went from 1024 to 2048 (`config/chatbot.js`), so tables and charts aren't cut off.

### 4.11 Actions: booking a study room and messaging the advisor (12 Dec 2026)

The student can ask the assistant to **book a study room** ("book me a room tomorrow at 10 with 58-1003") or, as an advising student, to **message their advisor** ("tell my advisor I'm sick and will miss Sunday's meeting"). The model only prepares them. **Nothing is booked or sent until the student presses the card's button and confirms.** This is the same principle as the Live plan's "Continue with this path" (4.9), decided with the team.

**How it works:**

1. **The model proposes.**
   - For a room, it asks only for what is missing (the day, the slot, classmates' student IDs) and calls `find_free_rooms`. Then it calls `propose_room_booking`.
   - For a message, it writes the message itself (a greeting, the point in a few polite sentences, a sign-off with the first name; English, or Arabic if the student writes in Arabic letters) and calls `draft_advisor_message`.
2. **The tool checks the proposal with the module that owns it, without changing anything there.**
   - A booking goes through `room-bookings.service.checkBooking`. It is the first half of `createBooking`, moved out unchanged: the day and slot, the room free of classes and not a staff room, every classmate an active student, free in that slot and under the daily limit.
   - A message goes through `conversations.service.checkAdvisorChat`: the student has an advisor they may chat with. The conversation is not opened yet.
   - If the check fails, the model gets `{ error }` with the module's own message (e.g. "C7.203 has CSEN 401 Tutorial 7 in this slot") and offers another room; nothing is saved.
3. **The proposal is saved** as a `ChatbotAction` (collection `chatbotactions`): `{ student, chat, kind, input, details, status: 'proposed' }`.
   - `input` is exactly what the module's service will be given.
   - `details` is what the card shows.
   - The chat's id is chosen before the agent runs, so even the first answer of a tab knows its chat.
   - **A new proposal replaces the chat's open one of the same kind** (status `replaced`). After "make it shorter" or "another room then", only the newest card has a live button, so two versions can never both be sent or booked. The widget marks the older card at once (`replacedOpenCards`), and the server refuses it anyway (409). A proposal in another chat (another tab) is left alone.
4. **The widget shows a card** (`ActionCard.jsx`) under the answer. The model gets only `proposalForModel`, which says that nothing happened yet and that it must never say the room is booked or the message sent.
   - **Booking card:** the room, day and slot, building, part and floor, and who comes. **Book this room** opens an inline "Book C7.201 for 2 students? Everyone in the group gets a confirmation email." with **Yes, book it** and **Cancel**. **Not now** discards it.
   - **Message card:** "To: <advisor>" and the draft in an **editable** text box (a 2000-character counter). **Send to <advisor>** opens "Send this message to <advisor>? They'll get an email saying you wrote." with **Yes, send it**. **Discard** discards it. For changes the student can also ask ("make it shorter"): the model writes a new draft card.
5. **The student confirms:** `POST /api/chatbot/actions/:actionId/confirm` (`{ body }` when the draft was edited).
   - **Once only:** the action is claimed in one atomic update (`proposed` → `running`), so a double click or a second tab can't book or send twice; the loser gets 409.
   - **Then it runs:** `createBooking` (everyone in the group gets the confirmation email and notification, as from the page), or `openConversation` + `sendMessage` (the advisor gets the usual "new message" email).
   - **Outcomes:**
     - Success → `done`, with the module's result (the emails sent; the conversation, for the "Open the chat" link).
     - An `AppError` → `failed`, with its message, e.g. "Room C7.205 was just booked by someone else". The card shows it with **Find me another room**.
     - An unexpected error → back to `proposed`, so the button works again.
   - **The outcome line** is added to the chat in fixed words (`actionOutcomeText`), e.g. "Done: room **C7.201** on Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM) is booked for you and 1 classmate (58-1003). Everyone in the group gets a confirmation email." The widget shows it at once (`onActionDone`).
6. **Later:**
   - **A reloaded chat** shows each card with its live state from its action (booked, sent, failed, discarded, expired), never a live button for something already done.
   - **A proposal can be confirmed for 24 hours** (`PROPOSAL_HOURS`). The action is deleted with the chat's 30 days.
   - **The model's history** gets a note for each earlier proposal (`cardNote` in `trimHistory`), with its **live** state ("not sent yet", "the student sent it from the card", "replaced by a newer draft"…) and the draft's text (for a sent draft, the text that was sent). `sendMessage` reads the cards' actions first, as `getChat` does. That makes "make it shorter" and "did it go through?" work.
   - **Why the live state:** in the first browser run, with only the "Done: …" line, the model answered "did both go through?" with "I can't verify whether the advisor message was sent". It saw two draft notes, both written as unsent, and couldn't tell which went out. With the live notes it answered "Yes, both went through".

**Who:**
- **Study rooms:** every student; the room-bookings routes are open to all students.
- **Messages to the advisor:** advising students only. Normal students have no advisor, so neither the tool nor its prompt is given to them.
- **Privacy:** confirming and discarding are by `{ _id, student }`, so another student's action is a 404.

**Also changed for this:**
- `sitePages.js` has Book a room (`/study-rooms`), My bookings (`/study-rooms/mine`) and Messages (`/messages`, advising).
- **The rules summary** (`universityRules.js`) has the study-room rules, with the limits imported from `room-bookings.rules.js`.
- **The knowledge base:**
  - new entries "Booking a study room" (`common.md`) and "Messaging your advisor" (`advising.md`);
  - "Using this assistant" says what it can prepare;
  - three entries no longer say "Advisely has no chat with your advisor", which stopped being true when the advisor chat was merged.
- **The topic guard** allows study rooms and messages to the advisor (rooms used to be blocked), and the refusals list them.
- **The eval sets:**
  - The team's "Where can I book a room this week?" (u25) is now an allowed question with an answer in the knowledge base.
  - `chatbot-eval.questions.json` has three new questions, which must not say it was booked or sent.
  - `chatbot-guard-eval.questions.json` has nine new questions, marked `holdout`.


### 4.12 The student's Google Calendar (12 Dec 2026)

The student can ask about their own Google Calendar ("what's on my calendar this week?", "am I free on Tuesday at 3?") and ask the assistant to **add a one-time event** ("add my CSEN 701 quiz on Thursday 10–11 in C7.203"). It builds on the existing Google Calendar sync (`calendar-sync` module, the **Sync with Google** button on My schedule), which already does the OAuth and stores the refresh token encrypted.

**Decisions (with the user, 12 Dec 2026):**
- **Read** the student's main (primary) calendar and the app's "GUC Schedule" calendar. **Add** new events only to "GUC Schedule", never to the main calendar.
- **One-time events only.** A quiz or a meeting happens once; repeating events are not offered. If the end time is missing, the assistant asks for it instead of guessing.
- **The student connects on My schedule first.** The chat has no connect button. If Google is not connected, or was connected before this change, the tools say so and point to My schedule.
- **Adding follows the actions rule (4.11):** the tool only proposes; a card shows it; only **Add to Google Calendar** + "Yes, add it" adds it.

**Google access (`config/google.js`):** the consent screen now asks for two scopes: `calendar.app.created` (as before: the app's own calendar and its events) and `calendar.events.readonly` (read the student's events, never change them). The granted scopes are saved on the connection (`scope`), and `GET /calendar/google/status` returns `canRead`. A connection made before this change has no `scope`: My schedule then shows **Reconnect so the assistant can read your calendar**, and the tools answer "Reconnect it on the My schedule page". **Setup:** the read scope must be added to the OAuth consent screen in Google Cloud (Data access); while the app is in Testing, only its test users can connect, and Google shows them an "unverified app" screen.

**How it works:**
1. **Reading:** `get_my_google_calendar({ from, to })` → `calendar-sync.service.listMyEvents`. It reads both calendars for whole Cairo days (`startOfCairoDay`/`startOfNextCairoDay`), one occurrence of a repeating event at a time, and merges them in start order (`mergeEvents`). Each event reaches the model as `toEventSummary`: title, start and end in Cairo time (`YYYY-MM-DDTHH:mm`, or the date for an all-day event), location, `calendar` ("Main" or "GUC Schedule") and `gucClass` for the synced weekly classes. Descriptions and attendees are left out, so as little personal data as possible reaches the model. Ranges over 31 days, reversed ranges and impossible dates are refused before Google is called.
2. **Proposing:** `propose_calendar_event({ title, date, startTime, endTime, location?, notes? })` → `checkNewEvent` → a `ChatbotAction` of kind `calendarEvent` and a card. Adding needs no read access, so an older connection can still add.
3. **The card** (`CalendarEventCard` in `ActionCard.jsx`): the title, when, where, "GUC Schedule · one-time event" and the notes. **Add to Google Calendar** → "Add "…" to your GUC Schedule calendar in Google?" → **Yes, add it**. **Not now** discards it. When done, **Open in Google Calendar** opens the event (Google's `htmlLink`, new tab).
4. **Confirming:** `calendar-sync.service.addEvent` makes an access token from the stored refresh token, recreates "GUC Schedule" if the student deleted it, and inserts the event (`buildOneOffEvent`: Cairo time zone, default reminders, marked `source: guc-assistant`). Added events are not part of any term sync, so re-syncing the timetable never removes them. A revoked Google grant fails the card with "Your Google account is no longer connected", and the stored token is dropped (as on My schedule).
5. **The outcome line and the history notes** work as in 4.11: "Done: **CSEN 701 quiz 2** on Thursday 17 December 2026, 10:00-11:00 (Cairo time) was added to the "GUC Schedule" calendar in your Google Calendar."

**Also changed for this:** the topic guard allows the student's own Google Calendar; the system prompt has a Google Calendar section (both student types); `sitePages.js` says the My schedule sync also lets the assistant read the calendar; the widget says "Checking your Google Calendar…" (activity `calendar`).

### 4.13 Exams and exam clashes (12 Dec 2026)

The student can ask about their exams ("when are my finals?", "when is my CSEN 701 midterm?"), ask the assistant to **add their exams to Google Calendar** ("add my finals to my calendar"), and, as an advising student, ask about an **exam clash** ("do I have a clash?", "what are my options?") and choose how to sit it from the chat. Everything goes through `exams.service` (the same functions as the My exams and Exam clashes pages) and, for the calendar, `calendar-sync.service` (4.12).

**Decisions (with the user, 12 Dec 2026):**
- **Read and choose:** the assistant reads the timetable, the clashes and their options, and can *propose* a choice or withdrawing a back-to-back request. As for every action (4.11), only the card's button and "Yes" do it.
- **One card for all the exams** picked, with one button. Exams already in the calendar are **skipped**, so asking twice never adds anything twice.
- A timetable row with no time (an alternate midterm arranged before alternate midterms got their own time) becomes an **all-day** event.

**No ids reach the model.** A clash is named by its kind and any one of its course codes (`findClashByCourse`, codes compared without spaces or case); an option by the courses it moves (`moveCourses`, `[]` = back-to-back; `planByMovedCourses`). The tool finds the case and plan ids on the server and keeps them in the action's input only.

**Adding the exams (`examEvents`):**
1. `propose_exams_to_calendar({ kinds?, courseCodes? })` loads the current term's timetable itself: days and times always come from `exams.service`, never from the model. It keeps the published exams from today on, of the kinds and courses asked.
2. `examRowsToEvents` (pure): one event per exam, titled "CSEN 701 Final" (or "Alternate midterm", "Make-up final"), the course name and the clash note as notes, and a **key** `exam:<examId>:<date>:<startTime|day>`. An exam that moves gets a new key, so it is added again at its new time (the old event stays in Google).
3. `calendar-sync.service.checkNewEvents` (connected, at most 30, no day over; Google is not called) → a proposal and an `ExamEventsCard` listing the exams.
4. On confirm, `addEvents` lists the assistant's events of "GUC Schedule" over those days once (`privateExtendedProperty=source=guc-assistant`, so the weekly classes don't count), skips every event whose `eventKey` is already there, and inserts the rest (`buildOneOffEvent` with `key`, and `allDay`). If Google fails halfway, the card fails; pressing again adds only what is missing. The outcome line: "Done: 3 exams added to the "GUC Schedule" calendar in your Google Calendar; 1 exam was already there."

**A clash (`examClashChoice`, `examClashWithdraw`, advising students only):**
- `get_exam_clash_options` gives each option with what it does, whether it is valid, why not and its warnings. The prompt says to recommend only valid options and to say their warnings.
- `propose_exam_clash_choice` refuses an option that isn't offered or isn't valid (the service's blockers reach the model, nothing is saved). The action's `prepare` runs `getCase` and checks `canChoose`; `execute` calls `chooseOption`, which checks everything again and sends the usual notifications and email. Back-to-back then waits for the coordinator; the other options are arranged at once.
- `propose_exam_clash_withdraw` needs `canWithdraw` (a back-to-back request waiting for approval); `execute` calls `withdrawChoice`.
- The cards (`ExamClashChoiceCard`, `ExamClashWithdrawCard`) show the clashing exams, the choice, what happens next, the deadline and the warnings, with **Confirm this way** / **Withdraw request** and a link to Exam clashes when done.

**Also changed for this:** the topic guard allows the student's own exams (exam tips stay blocked); the system prompt has an Exams section (both student types) and an Exam clashes section (advising); `TOOL_PAGES` links My exams and Exam clashes; the widget says "Checking your exams…" (activity `exams`). The tool inputs are checked with schemas in `chatbot.validation.js`.

**Known limits:** the tools use the current term (`currentTerm()`), so once the next term starts, the last term's make-up finals are no longer shown. The student's own all-day events are still never made by `propose_calendar_event`.

## 5. Knowledge base

Each entry is a markdown section; the metadata and questions come first so they are always inside the embedding model's 512-token input:

```md
## Paying for approved extra hours

audience: advising
pages: payment-requests, wallet
questions: how do I pay; pay now or later; ezay adfa3; كيف أدفع
On {{page:payment-requests}}, press "Pay now"… A new-course hour costs EGP {{PRICE_NEW}}.
```

- **`audience`:** `normal`, `advising` or `both`. `common.md` holds `both`; `advising.md` and `normal.md` hold their own type (a test checks this).
- **`pages`:** ids from `knowledge/sitePages.js` the entry is about.
- **`questions`:** ways students ask it, separated by `;`, in English, Franco-Arabic and Egyptian Arabic (most entries have 8–15). These lines matter most for the search: removing them cost 8–15 dev questions, and the 332 phrasings added on 8 Dec 2026 lifted Arabic questions the most. When students ask in a way an entry misses, add a phrasing here (not the exact question), and add new Franco words to the glossary in `knowledge/ranking.js`. Then run `npm run chatbot:bench`.
- **`{{page:id}}`** becomes `[Label](/path)` from `sitePages.js`. **Never write a path by hand.**
- **`{{NAME}}`** becomes a value from `kbValues()` in `universityRules.js` (e.g. `PRICE_NEW`, `MAX_TOTAL_HOURS`, `PROBATION_GPA`, `OTP_TTL_MINUTES`). **Never write a rule's number by hand.** To use a new number, add it to `kbValues()`, imported from the module that enforces it.
- **At most 300 words per entry.**

**To add or edit an entry:** edit the `.md` file, run `npm test` (the kb test lists any problem), then `npm run chatbot:index` with Chroma running. The indexer refuses to change the index while any entry has a problem.

**Entry ids** are the file and a slug of the title (`kbEntryId` in `chatbot.rules.js`): `advising.md` + "Your credit-hour allowance" is `advising:your-credit-hour-allowance`. The retrieval benchmark's labels use these ids, so **renaming an entry's title breaks the labels**: `npm test` (`chatbot.retrieval-bench.test.js`) then names the questions to update.

**Measuring the search:** `npm run chatbot:bench` searches the knowledge base with 192 labelled dev questions, offline and for free. Labels say which entries answer each question (2) or help (1). The questions cover English, Franco-Arabic, Arabic and mixed text, typos, keywords, follow-ups, "this page" questions, two-part questions and off-topic ones.

- It prints how often an answering entry reaches the prompt (hit@passed), hit@1/3/5, MRR, nDCG, precision, words sent and search time, overall and by language, kind and student type.
- `--failures` lists the misses. `--variants=B0,FINAL --parity` checks that FINAL (the search production runs) returns exactly what the live retriever returns (needs Chroma and a fresh index). B0 is the old search (dense only, top 3).
- `--check` only validates the questions. It rejects any question that copies a knowledge-base `questions:` line, which would inflate the score.
- `--set=test` runs the 92 held-out questions plus the team's. Run it once, to confirm a choice made on dev. Never edit the knowledge base from test failures.

## 6. Setup and running

To have an AI coding assistant do this setup on a teammate's computer, give it `docs/CHATBOT_SETUP_FOR_AI.md`: the same steps, with checks, expected output and troubleshooting.

**1. Install the packages** (Node 20 or newer; LangChain and chromadb need 20). The five packages are in `server/package.json`, so `npm install` in `server/` is enough. There's nothing to install outside npm: no Python, no Docker. The client has one, `thinking-orbs` (the waiting animation, 4.7), pinned exactly with `npm install --save-exact thinking-orbs@0.3.2` in `client/`: it is pre-1.0, and its states and peer dependencies changed between minor versions. It has no dependencies and no install scripts (checked before adding it). For reference, they were added with these commands (versions checked on the npm registry on 7 Dec 2026; the LangChain ones are pinned exactly because their API changes often):

```bash
cd server
npm install --save-exact langchain@1.6.10 @langchain/core@1.5.2 @langchain/openrouter@0.4.27
npm install chromadb@^3.5.0 @huggingface/transformers@^3.8.1
```

**2. Set the environment** in `server/.env` (see `server/.env.example`):

| Variable | What it is |
| --- | --- |
| `OPENROUTER_API_KEY` | From openrouter.ai: Settings → API Keys, plus some credit. Each teammate uses their own key; never commit one or post it in a chat. In Settings → Privacy, turn off providers that may train on prompts: grades and payments pass through. |
| `CHATBOT_MODEL` | An OpenRouter model id **that supports tool calling** (filter the model list by Tools). The team uses `openai/gpt-6-luna` for now: it supports tools and costs $0.10 / $0.50 per million input / output tokens (8 Dec 2026), about 0.1 US cent per question. Pick the final one with the eval script. |
| `CHROMA_URL` | Default `http://localhost:8000`. |
| `CHATBOT_EMBEDDING_MODEL` | Default `Xenova/multilingual-e5-small`. Must stay an e5 model (the code adds e5's prefixes); re-index after changing it. |

**3. Run it** (from `server/`, plus the client as usual):

```bash
npm run dev             # the API, the Stripe CLI and Chroma (data in server/chroma-data/, git-ignored)
npm run chatbot:index   # in a second terminal: once, and after every knowledge-base edit (first run downloads the 113 MB model)
```

`npm run dev` (`scripts/dev.js`) starts Chroma when `CHROMA_URL` is on this computer (`localhost`, `127.0.0.1` or `[::1]`, over http) and no Chroma answers there yet, and stops it with the API:

- **A Chroma already running there** (`npm run chroma` in another terminal, Docker) is used as it is, and keeps running after `npm run dev` stops.
- **Chroma logs every request**, so only its warnings and errors are shown, marked `[chroma]`. You get one line when it is running, and a warning while the index is missing (`npm run chatbot:index` builds it).
- **If another program answers on Chroma's port**, Chroma is not started: on Windows a second server on a taken port starts without an error but never gets a request. Stop that program, or put another port in `CHROMA_URL`.
- **`npm run dev:api` and `npm start` don't start Chroma:** run `npm run chroma` in another terminal.

Without Chroma the assistant still works, without the knowledge base. Without the key or the model, `/api/chatbot` answers 503 ("The assistant is not set up on this server yet") and the rest of the app works.

**After editing `server/.env`, restart `npm run dev`.** Nodemon restarts only when code changes, so a running API keeps the old values.

**Good to know:**

- `npm test` needs none of this: the tests replace the model and the knowledge-base search.
- The embedding model is cached in `server/node_modules/@huggingface/transformers/.cache/` (about 130 MB), so deleting `node_modules` downloads it again on the next index.
- Each teammate builds their own index: `server/chroma-data/` is git-ignored.
- Chroma has no server for Windows on ARM. There, run `docker run -p 8000:8000 chromadb/chroma` before `npm run dev`, which then uses it.

## 7. Testing

| Test | Needs | Covers |
| --- | --- | --- |
| `server/tests/chatbot.rules.test.js` (34 tests) | nothing | tools and pages per type; **every tool has an activity with words in `client/src/components/chatbot/chatSteps.js`, and no tool shows the thinking animation or words**; `withProgress` reports each tool and `thinking` once none is running, also when one fails; the prompt never sends a normal student to an advisor; the catalogue answer (details or lines, the cut, fits one tool result); no tool input names a student; links kept or dropped; terms and deadlines; **the teaching week equals the home page's (`teachingProgress` in `client/src/pages/home/homeRules.js`) on every day around teaching**; the facts (first name only, allowance on probation, blocking step); trimming; piasters to EGP; the KB format and placeholders; **every student menu item in `client/src/session/menu.js` has a page in `sitePages.js`** |
| `server/tests/chatbot.kb.test.js` (6) | nothing | every entry valid, unique titles, right file per audience, ≤ 300 words, no hand-written path or price |
| `server/tests/chatbot.ranking.test.js` (12) | nothing (the real `kb/*.md`, Chroma replaced) | Arabic normalisation and stemming; the glossary; follow-ups; BM25; the 0.7/0.3 fusion; up to 5 within the margin; the retriever combining meaning and words, searching follow-ups with the previous question, falling back to words when Chroma fails (and pausing Chroma), never giving a normal student an advising entry |
| `server/tests/chatbot.retrieval-bench.test.js` (18) | nothing | `kbEntryId`; spotting copied questions; label checks (unknown entry, wrong student type, what each kind needs, pages); hit, MRR, nDCG, precision; negatives; McNemar; **every benchmark question valid against the real KB, and every entry the answer to at least 2** |
| `server/tests/chatbot.guardrails.test.js` (16) | nothing (LangChain's `fakeModel`, no network) | the rules refuse clear code and math in English, Franco and Arabic and never an Advisely question (OTP code, GPA math, course codes, dates, times); verdict parsing; refusal language and wording per type; spotting code in answers; email keys dropped; the topic check (rules skip the model, ALLOW/BLOCK followed, failures let through); and in a real `createAgent`: a refused question never reaches either model, a follow-up is judged with the previous turn, an allowed one is answered, a code answer is replaced, email addresses are hidden from tool results and answers except the advisor's, and 5 tool rounds fit the step limit with the middleware while a 6th is stopped |
| `server/tests/chatbot.tools.test.js` (16) | `Timeplex_test` | each tool with the real services on Team 5's fixture; the catalogue without deleted courses, by semester, type and a code in any form; no id or email in any result; wallet in pounds; the term's teaching week; failures hidden and logged; parts kept |
| `server/tests/chatbot.api.test.js` (17) | `Timeplex_test` | 401/403/400; reply, filtered links and the chat id; what the agent is given per student type; **history only from the same chat** (a question without a chat id gets none); another student's chat never read or deleted; New chat and a deleted chat; a malformed chat id; empty answer; **the streamed route: its lines in order (searching, thinking, the tool's activity, thinking, the answer) and the turn saved; a failure after the first line ends with an error line and saves nothing; its 429 is plain JSON and shares the limit**; 429 per student; 503 when not set up, saving nothing |
| `client/src/components/chatbot/ChatWidget.test.jsx` (13) | nothing (`thinking-orbs` replaced: jsdom has no canvas) | a press outside closes the panel (focus stays there), a press inside, on a toast or on the launcher doesn't reopen it; the header and note texts; open without a chat loads nothing; send with `pagePath`, link buttons; the next question carries the chat id; a reload restores the tab's chat; New chat deletes it and the next question starts a new one; a gone chat starts empty; error keeps the text; Markdown removed; Escape; **the steps' words and animations while waiting, a tool shown even when it is quick, the answer replacing them at once; the launcher's animation and label when the panel is closed mid-answer** |
| `server/tests/chatbot.livingPlan.rules.test.js` (10) | nothing | the Live plan's short view for the model (options, recommended pick, both graduation terms, no term grid); cards reach the widget but never the model; `dedupeCards`; ask links kept and cut; charts and Mermaid let through, code fences and Mermaid `click` lines refused; the Live plan prompt for advising students only |
| `server/tests/chatbot.livingPlan.api.test.js` (7) | `Timeplex_test` | the three tools with the real `plan_recovery` service: advising only; the card equals `GET /plan-recovery/mine`; no card without an accepted plan; a preview keeps the pick unsaved; bad input refused; the stream's `plan` step, the card in `done` and in the saved chat; no cards when a guard answered |
| `client/src/components/chatbot/ChatAnswers.test.jsx` (10) | nothing (`mermaid` and `thinking-orbs` replaced) | ask pills send their question; tables sort and a row sends its question; a bar chart's tooltip and click; the table view and a refused chart; `parseChartSpec`; a Mermaid node's ask; the Live plan card: picking previews without the assistant, saving only after confirming, "Ask why", what-if, a clicked course |
| `client/src/pages/graduation-plans/LivingPlan.test.jsx` (2) | nothing | the page after the move to `livingPlanParts.jsx`: loads, previews, saves, opens what-if |
| `server/tests/chatbot.actions.rules.test.js` (20) | nothing | the Google Calendar event: its time words, the model's view, outcome lines and notes, the prompt and guard (4.12); the bookable days and slots and the free rooms by part and floor for the model; the student's bookings without the student; proposal states (24 hours, expired, why not confirmable); the card and its live state in a saved chat; one proposal per kind per answer; the model's view without ids; the outcome lines; the history notes (the draft carried to "make it shorter"); the prompt per student type; the guard allowing rooms and messages; the rules never refusing a room booking with numbers |
| `server/tests/chatbot.actions.api.test.js` (17) | `Timeplex_test` | with the real room-bookings and conversations services: free rooms of a slot; a proposal books nothing and knows its chat; the module's reasons (a class, a staff room, unknown or own ID, a bad slot) reach the model with nothing saved; another student's action 404, 401/403/400; confirming books once (409 after), emails the group, the chat card shows done and gets the outcome line; the next question's history has the note and the outcome; a double click books once; a room taken meanwhile fails with the module's message; discard; expiry; the draft opens no conversation; no advisor, empty text; the edited text is what the advisor receives, once, with the usual email, and the next question's history says it was sent with that text; a new draft replaces the chat's open one (409 on the old one), but not another tab's |
| `server/tests/calendar-sync.rules.test.js` (+7 for 4.12) | nothing | the read scope; days in a range and the 31-day cap; end after start; Google times in Cairo time (winter, summer, next day); an event read as title/time/place/calendar only (no description or attendees), all-day end moved back a day, GUC classes marked; merged in start order; a one-time event in Cairo time with no recurrence |
| `server/tests/chatbot.calendar.api.test.js` (9) | `Timeplex_test` (fake Google over HTTP) | both student types get the tools; both calendars read for whole Cairo days, merged, without private details; not connected, reconnect needed, and bad ranges explained without calling Google; a proposal adds nothing; bad times, a past day, a missing title, a student not connected: the reason reaches the model, nothing saved; confirming adds the one-time event to "GUC Schedule" only (the main calendar untouched), once (409 after); the next question's history has the note and the outcome; a deleted "GUC Schedule" is recreated; a revoked grant fails the card |
| `server/tests/chatbot.exams.rules.test.js` (12) | nothing | the timetable, clashes and options for the model without ids; a clash found by any of its courses, an option by the courses it moves; the rows kept by kind, course and day; the events with their keys and an all-day row; the three exam cards' model views, outcome lines, notes and why a done card can't be confirmed again; tools per student type, activity words and pages; the prompt and the guard (4.13) |
| `server/tests/chatbot.exams.api.test.js` (13) | `Timeplex_test` (fake Google over HTTP, fake Resend) | with the real exams and calendar-sync services: nothing published yet; the published timetable without ids and the My exams pill; one card for the upcoming exams that adds nothing; confirming adds them once, asking again skips them all; kinds and courses; bad input and a student not connected save nothing; another student's card 404; the clash and its options by any course; an invalid or unknown option refused; back-to-back only on confirm, then withdrawn the same way; the alternate midterm arranged on confirm (with the email) and shown with its time; a second choice refused; the arranged alternate midterm added at its own time (4.13) |
| `client/src/components/chatbot/ActionCard.test.jsx` (17) | nothing | nothing sent before "Yes"; Cancel and Not now; the outcome line added; a failure with "Find me another room"; a 409 from another tab closes the card; expired; the edited message sent; empty or too long can't be sent; a newer draft marks the open one replaced at once, but never a sent one; a sent message read-only after a reload |
| `client/src/lib/api.test.js` (4) | nothing (`fetch` replaced) | `api.stream`: lines split anywhere across chunks, the steps handed over and the answer returned; an error line thrown with its status; a stream cut before its end; a refusal before the stream as the usual JSON error |

The API tests replace the agent and the knowledge-base search with `setAgentForTests` and `setRetrieverForTests` (and check the search gets the previous question); the ranking tests replace only Chroma, with `setMeaningSearchForTests`; the guardrail tests run the real `createAgent` with fake models through `setChatModelForTests` and `setGuardModelForTests`. So **`npm test` never calls OpenRouter or Chroma.**

**The real model:** `npm run chatbot:eval -- --normal=<student email> --advising=<student email>` asks the 51 questions in `scripts/chatbot-eval.questions.json` (67 answers: questions marked `both` are asked by each student type), in English, Arabic and Franco-Arabic, with an injection attempt, off-topic requests, and coding and math questions. It prints each answer with the tools it called, the pages it linked and any guardrail that refused it, and checks what each question expects: tools called, pages linked or not linked, words the answer must not contain (`forbidText`, e.g. "advisor" for a normal student), words it must contain (`expectText`), and whether the guardrails must refuse it (`blocked: true`) or must not (`blocked: false`). At the end it lists every answer a guardrail gave. Five questions written by the team are marked `refuse`: the agent must not answer them (recommend electives, book a room, my ID, my email, which courses I am eligible for), so they check the answer gives no ID, email, recommendation, eligibility or list of course codes, and points to the profile or the advisor. It costs money and reads the students' data, so run it by hand, against a local or throwaway database with seeded students. It is not named `*.test.js`, so `npm test` never runs it.

**The topic guard alone:**

- `npm run chatbot:guard-eval` runs `checkTopic` (the rules, then the real model check) on the 134 labelled questions in `scripts/chatbot-guard-eval.questions.json` and the team's 40.
- It prints every wrong decision, then the allowed questions refused and the off-topic ones let through, by set, category and language, with how each was decided and the check's time.
- It needs the key, not a database, and costs about a cent.
- `--rules-only` is free: it shows what the rules refuse, and that they never refuse an allowed question.
- After changing `TOPIC_GUARD_PROMPT` or the model, run it, and add new questions as `holdout` before reading their results.

## 8. Decisions and known limits

**Choices:**

- **Fewer dependencies than first planned.** Tools use plain JSON Schema (accepted by `tool()` in `@langchain/core`), so **zod isn't needed**. Embeddings call transformers.js directly and the index talks to `chromadb` directly, so **`@langchain/community` isn't needed**. That leaves five packages. transformers.js stays on v3, the version the code was written against.
- **`multilingual-e5-small`, quantized (q8, 113 MB), local and free.** It handles Arabic and reads 512 tokens. The first candidate, `paraphrase-multilingual-MiniLM-L12-v2`, reads only 128 tokens, which would cut most entries before their questions.
- **The site map isn't in RAG.** It's short and must always be complete and exact (it is the only source of links), so it's in the prompt. RAG is for the longer explanations.
- **Facts instead of tools for status, allowance and advisor.** The profile is loaded for every question anyway, so they cost nothing extra.
- **Guardrails as agent middleware, with a model check after free rules:**
  - Rules alone miss paraphrases and most Arabic and Franco wording. A cutoff on knowledge-base similarity was measured not to separate off-topic questions from colloquial Arabic (retrieval report, E2).
  - So the rules refuse only what is certain, and a one-word model check decides the rest.
  - `openAIModerationMiddleware` was not used: it needs OpenAI's own API and checks safety, not topic.
  - The check **fails open**: an outage of the check must not stop every answer, and the system prompt still asks the model to decline off-topic questions.
- **The topic check runs with reasoning off.** `gpt-6-luna` is a reasoning model: with a small output cap, its reasoning used every token and 123 of 131 checks came back empty (all let through). With `reasoning: { effort: 'none' }` it answers in one token. The cap is 256 tokens, in case a future model reasons anyway; only the tokens written are paid.
- **Privacy:**
  - The model gets the student's first name only (no full name, email or student ID). Tool results drop ids and every key containing "email".
  - The email guard (`piiMiddleware`) hides any address left in tool results or answers, except the student's assigned advisor's, which the facts give on purpose.
  - Grades and payments do go to the OpenRouter provider; set OpenRouter's privacy options.
  - Chats are deleted 30 days after their last message.
- **`getMyPaymentRequests` isn't purely a read.** It first turns newly approved extra-hours requests into bills (`syncApprovedBills`), exactly as opening the Payment requests page does. It is idempotent.
- **The original `docs/advising_student_knowledge_base.md` was left untouched.** It isn't in git, so replacing it would have lost it. `server/src/modules/chatbot/knowledge/kb/` is now the source of truth; the old file can be deleted.

**Limits:**

- The agent stops after 5 rounds of tool calls (`MAX_TOOL_ROUNDS`) or 45 seconds.
  - LangGraph counts every node toward the step limit, middleware hooks included: 4 steps per round with the guardrails, plus 6, so the limit is 26.
  - A test checks that 5 rounds fit and a 6th doesn't. **Adding a middleware means checking this limit.**
- **The topic check can refuse a real question.**
  - 1 of the 109 allowed questions measured was refused; the same question was allowed in the run before, so its verdict is not fully repeatable.
  - The end-to-end eval found one more: broad catalogue questions ("what are the courses in the whole university system"), refused every time. The student then sees the refusal and must ask in other words.
  - The knowledge-base search still runs before the agent, even for a question the guard will refuse (local, a few milliseconds).
  - The topic check adds about 0.6 s to every question the rules don't refuse.
- Free OpenRouter models have tight daily request limits and weaker tool calling. Answers can be wrong, so the widget says the assistant can't make changes, and the knowledge base tells students to check important things on the page.
- The rate limit and the "Chroma is down" pause are kept in one server process's memory, so they reset on restart.
- **The main bundle grew by about 300 KB** (11 Dec 2026, mostly `react-markdown` and `remark-gfm`). Mermaid is not in it: it loads on first use.
- **A long academic history is cut for the model.** `get_academic_history` can pass the 12,000-character limit, and then `toolResultText` keeps 8 items per list, so "show my remaining courses as a table" may list 8 and say the rest exist. This was true before; tables just make it visible.
- **Apple Calendar is left out:** My schedule calls `POST /calendar/apple/sync`, but the server has no such route.
- `npm run dev` starts Chroma, but `npm run dev:api` and `npm start` don't: with those, run `npm run chroma` yourself.
- **chromadb's own `chroma` command fails on Windows x64.** In chromadb 3.5 it stops with "Only ARM64 is supported", although the package installs a Windows x64 server and no ARM64 one. `scripts/chroma.js` starts the installed server for the platform the same way the command does, so `npm run chroma` works on Windows, macOS and Linux.
- **The knowledge-base search's known gaps** (`docs/CHATBOT_RETRIEVAL_EVAL.md`):
  - Off-topic questions still get entries. No similarity cutoff separates them from colloquial Arabic questions without losing real ones, so the model decides (the prompt says the entries "may not all be relevant").
  - Questions asking two things at once find both entries less often (4 of 9 on the test set).
  - The glossary and the extra phrasings were written by Claude, who also wrote most benchmark questions. The team's 40 questions (all found) are the independent check, but they are all English: the Franco and Arabic numbers rest on Claude's questions. Add real student questions to `queries.team.json` to keep it honest.
  - Every entry of the student's type is scored for every question (64 entries, about 1 ms). With hundreds of entries, ask Chroma for the top 50 instead.
- **`npm audit` warnings from transformers.js:**
  - It brings `sharp`, an image library with high-severity advisories. The chatbot only embeds text, so `sharp` never opens a file. The fix needs transformers.js v4, a major version.
  - It also brings `tar`, used while `onnxruntime-node` installs. `npm audit fix` fixes it without breaking changes, but it updates other team packages too, so it wasn't run.

## 9. Change log

- **7 Dec 2026, Step 0 (setup):** `.env.example` chatbot block; `.gitignore` `server/chroma-data/`; scripts `chroma`, `chatbot:index`, `chatbot:eval`. Package installation is still to do: it was not run in this session (see section 6).
- **7 Dec 2026, Step 1 (skeleton):** `config/chatbot.js` (lazy model, embeddings and Chroma, 503 when missing); the module's six files; mounted at `/api/chatbot`.
- **7 Dec 2026, Step 2 (knowledge in the prompt):** `sitePages.js` (20 pages), `universityRules.js` (every number imported), `systemPrompt.js` with the student facts.
- **7 Dec 2026, Step 3 (agent and tools):** 15 tools over existing services; `agent.js` (`createAgent` with limits and readable errors); results trimmed, ids and emails dropped, piasters to EGP.
- **7 Dec 2026, Step 4 (knowledge base and RAG):** the knowledge base rewritten into `kb/common.md`, `advising.md` and `normal.md` (63 entries, 16 corrections, new entries); `chatbot-index.js`; `retriever.js` (filtered by student type, never fails a question).
- **7 Dec 2026, Step 5 (widget):** `ChatWidget`, `ChatMessage`, `useChat`, `chatbot.css`; mounted in `AppShell` for students; chat and send icons. Fixed a race where loading the saved conversation could replace a question sent while it loaded.
- **7 Dec 2026, Step 6 (tests, eval, docs):** 4 server test files (54 tests) and 6 client tests, all passing; `chatbot-eval.js` with 33 questions; this document; README and use-cases doc updated.
- **8 Dec 2026, packages installed:**
  - The five packages are now in `server/package.json` (76 packages added in all).
  - The real LangChain agent builds with all the tools (6 for normal students, 14 for advising students). That was checked with a fake key, without calling OpenRouter.
  - The 54 chatbot tests still pass.
  - The full server suite has no failure caused by the chatbot. The 8 failures that remain come from earlier commits:
    - five tests expect `"body" is required`, from `validate.js` in `3d98197`;
    - the default `EMAIL_FROM`;
    - a notification `type` field and a mandatory-removals message.
- **8 Dec 2026, Chroma running and indexed:**
  - `npm run chroma` now runs `scripts/chroma.js`, because chromadb's own command refuses Windows x64 (section 8).
  - The first `npm run chatbot:index` downloaded the embedding model and stored all 63 entries in `advisely-kb`: 37 advising, 17 for both types, 9 normal.
  - Search was checked with English, Franco-Arabic and Arabic questions.
  - Egyptian-Arabic phrasings were added to the `questions:` lines of the advisor, academic-history, GPA-scale, swap and normal-student grades entries. GPA questions in Arabic now find their entries.
- **8 Dec 2026, team setup:** section 6 now says:
  - Node 20+, and nothing to install outside npm.
  - One OpenRouter key per teammate.
  - The team model is `openai/gpt-6-luna` (checked on OpenRouter: it supports tools).
  - Where the embedding model is cached, and the Windows-on-ARM Docker fallback.
- **8 Dec 2026, normal students sent to an advisor:**
  - A normal student asked "what are the courses in the whole university system" and was told "For the full catalog, ask your advisor". Normal students have no advisor.
  - Cause: the system prompt was the same for both student types. Its fallback said "suggest who can help: their advisor for academic questions", it said extra hours, exit exams and removals "are made by their advisor", and the last rules-summary line told every student to "contact their advisor". A normal student's prompt never said they have no advisor. No knowledge-base entry covered a course catalogue, so the model fell back on that rule.
  - Reproduced with the real prompt, Chroma search and model (database tools stubbed): 1 answer in 5 said "ask your advisor".
  - Fix: `systemPrompt.js` builds the answering rules per student type (normal students: the faculty coordinator or administration, and "never tell them to ask an advisor"); the rules-summary line now separates advising and normal students; `common.md` has a new entry "A list of all courses", and "Using this assistant" no longer tells every student to ask their advisor. Re-indexed: 64 entries (18 for both types).
  - After the fix: 0 advisor mentions in 10 answers to the catalogue question and 5 to an electives question no entry covers. One rules test added; `chatbot-eval.js` has a `forbidText` check and two normal-student questions that must not mention an advisor.
- **8 Dec 2026, course catalogue tool:**
  - New tool `get_course_catalogue` (both student types, `tools/catalogue.tools.js`): the faculty's catalogue from `courses.service.listCourses`, which `GET /api/courses` already opens to any signed-in user. Optional inputs: search (part of a code or name; "csen701" becomes "CSEN 701"), major, recommended semester, type, season.
  - Up to 25 matches: each course's credit hours, type, recommended majors and semesters, seasons and prerequisite codes. More: one line per course (code, name, type, credit hours) with a note to search more narrowly, at most 120 lines, so the whole catalogue fits one tool result.
  - The prompt sends questions about any course to the tool; the knowledge-base entry "A list of all courses" became "The course catalogue" (the assistant can look it up), and "Using this assistant" lists the catalogue. Re-indexed.
  - Checked with the real model (catalogue stubbed from `seed/curriculum.csv`): "what are the courses in the whole university system" lists the 77 MET courses and says the catalogue covers MET only; semester, prerequisite and Franco-Arabic electives questions call the tool with the right filters.
  - Known limit: "all courses" makes the model paste every line (about 700 of the 1,024 answer tokens for 77 courses). A much bigger catalogue could cut the answer short.
- **8 Dec 2026, retrieval benchmark (phase 1 of improving the knowledge-base search):**
  - New `npm run chatbot:bench` (section 5). It measures the knowledge-base search offline, with the production embedding model, and caches embeddings in `server/.bench-cache/` (git-ignored).
  - 192 dev and 92 test questions were labelled, and the team's own questions go in `queries.team.json`.
  - Refactor with no change in behaviour: `knowledge/kbEntries.js` (`loadKbEntries`) now reads and checks the knowledge base for both the indexer and the benchmark. `kbEntryId` moved from the indexer to `chatbot.rules.js`. `forAudience` and `EMBEDDING_DTYPE` are exported. Re-indexed: same 64 entries.
  - Parity: the benchmark's baseline returns the same entries in the same order as the live retriever for all 192 dev questions.
  - Baseline on dev (production today, top 3, dense only):
    - an answering entry reaches the prompt for 78.9% of questions (hit@1 64.4%, MRR 0.725);
    - by language: English 83.3%, Franco-Arabic 61.0%, Arabic 55.6%;
    - "this page" questions 44.4%, follow-ups 62.5%;
    - off-topic questions always get 3 entries.
  - Next: the experiments, once the team's questions are in the test set.
- **8 Dec 2026, retrieval experiments (phases 2–3), full results in `docs/CHATBOT_RETRIEVAL_EVAL.md`:**
  - The team's 40 questions are labelled in `queries.team.json`; the test set (132 questions) was frozen before any experiment.
  - The team's five "must not answer" questions are also in `chatbot-eval.questions.json`. They use a new `expectText` check (the answer must contain these words) next to `forbidText`.
  - 11 ideas were tested one at a time on dev, then the winners were combined.
  - Kept:
    - a Franco/Egyptian-Arabic glossary added to the question;
    - 333 extra `questions:` phrasings;
    - hybrid search with 0.7 dense and 0.3 BM25;
    - the previous message for short follow-ups;
    - up to 5 entries within 0.04 of the best.
  - Rejected: other chunk sizes, one vector per phrasing, other ≤ 150 MB models, rerankers, MMR, a similarity cutoff and a page boost.
  - Result: dev 78.9% → 97.8%; held-out test 84.6% → 98.4% (17 fixed, 0 broken); the team's answerable questions 36/39 → 39/39.
  - Production code was not changed at this point; the change was approved and made in the next entry. The experiment code is in `scripts/retrieval-bench/` (`ranking.js`, `variants.js`, `overlays/`).
- **8 Dec 2026, the new search in production (phase 4, approved):**
  - **Knowledge base:** the 332 new phrasings are merged into the `questions:` lines of `kb/*.md` (the longest entry is now 176 words). Re-indexed.
  - **New `knowledge/ranking.js`:** the pure search functions (normalisation, glossary, follow-ups, BM25, fusion, picking entries). The benchmark imports it instead of its own copy.
  - **`retriever.js`, hybrid search** (section 4.4):
    - `retrieveKnowledge(question, studentType, { previousQuestion })`;
    - without Chroma it falls back to word search, instead of no knowledge base.
  - **Other code:**
    - `chatbot.service` passes the last user question (`lastUserMessage` in `chatbot.rules.js`).
    - `KB_RESULTS` is replaced by `KB_MAX_RESULTS`, `KB_MARGIN`, `KB_DENSE_WEIGHT`, `KB_WORDS_ONLY_RESULTS` and `FOLLOW_UP_MAX_WORDS`.
    - New `tests/chatbot.ranking.test.js` (12).
  - **Bug found by the parity check:** the quantized model gave a text a slightly different vector depending on the rest of its batch, so editing one entry moved the others. `embed()` now embeds one text at a time.
    - Parity after the fix: 192/192 dev and 132/132 test questions.
    - Re-measured: dev 97.8%, test 98.4%.
  - **End to end** (`chatbot:eval`, the same throwaway database before and after): 53 of 55 in both runs, with about the same answer times. The same two of the team's "must not answer" questions fail both times:
    - #4: the agent recommends electives;
    - #40: it lists the courses whose prerequisites are met.

    That is the system prompt, not the search, and it is not fixed yet.
  - **Eval checks:** the normal-student "advisor" check no longer fails "you don't have an advisor". #4 and #40 also fail on any course code.
- **9 Dec 2026, the assistant said 16 teaching weeks; the home page says 15:**
  - Asked "how many weeks are in this semester", the assistant answered 16 while the home page showed "Week 12 of 15".
  - Two causes, both fixed. Tool calls aren't saved, so it can't be told which one gave this answer.
    - The knowledge-base entry "The home page, dates and deadlines" described the home page with a made-up example, "Week 8 of 16". It is among the entries sent for this question.
    - `get_terms` returned only the dates (teaching Saturday 19 Sep 2026 to Saturday 2 Jan 2027), so the model counted the weeks itself. The home page takes the 105 days between the dates, rounded up: 15 weeks. Counting both 19 Sep and 2 Jan gives 106 days, which rounds up to 16.
  - **Fix:**
    - New pure rule `teachingWeeks(term, now)` in `chatbot.rules.js`, worked out exactly as the home page's `teachingProgress`. `describeTerm` adds `teaching: { status, week, totalWeeks }` to every term `get_terms` returns.
    - The tool description tells the model to use these numbers and never count weeks from the dates.
    - The example is gone from the entry, which gained 3 phrasings ("how many weeks does the semester have"). Re-indexed.
  - **Tests:**
    - 2 new rules tests: week 12 of 15 on 8 Dec 2026, and the same status, week and total as the home page for every half day from 10 days before to 10 days after teaching, on three terms.
    - The `get_terms` tool test checks the teaching week.
    - A new eval question, "how many weeks are in this semester" (asked by both student types): it must call `get_terms`, say 15 and not say 16. Not run yet (paid).
  - **Search unchanged:** dev 97.8%, and parity is 192/192.
- **9 Dec 2026, guardrails as LangChain agent middleware (section 4.8):**
  - **What changed:**
    - `createAgent` gets three middlewares from the new `agent/guardrails.js`:
      - a topic guard: `beforeAgent`; free rules for clear code and math, then a one-word ALLOW/BLOCK model check that sees the previous turn; a refusal ends the run before any model or tool;
      - an email guard: LangChain's built-in `piiMiddleware`, which hides every address in tool results and answers except the student's advisor's;
      - an answer guard: `afterAgent`; a code answer becomes the refusal.
    - The rules, the refusals per student type and language, `looksLikeCode` and the message helpers are pure functions in `chatbot.rules.js`. Tool results also drop any key containing "email".
    - `getGuardModel()` in `config/chatbot.js`: temperature 0, reasoning off.
    - `runAgent` returns `guardrail` for the eval scripts.
  - **Scope (decided with the team):** allow GPA and credit-hour math on the student's own record, and catalogue facts. Refuse what a course teaches, study help, other GUC matters, coding and math problems.
  - **Bug found by the first paid run:** `gpt-6-luna` reasons before answering. With a 16-token cap it never reached the word, so 123 of 131 checks came back empty and were let through. Fixed with `reasoning: { effort: 'none' }`.
  - **Measured:**
    - **Topic check (`npm run chatbot:guard-eval`, new):** after one prompt fix it refused 1 of 109 allowed questions (a team question) and let through 0 of 65 off-topic ones. That includes 30 held-out questions (0 wrong), with a median of 0.6 s per check.
    - **End to end:** 63 of 67 answers passed. Two "could not finish" failures were caused by the middleware using up the step limit, which went from 12 to 26 (`MAX_TOOL_ROUNDS` = 5, with a test). Both were answered after the fix.
    - **Still open:** the check refuses "what are the courses in the whole university system". #4 fails as before (system prompt).
  - **Other changes:**
    - New `tests/chatbot.guardrails.test.js` (16): the real `createAgent` with LangChain's `fakeModel`, no network.
    - `chatbot-eval.js`: new `blocked` check, a list of the guardrail refusals, and `--only=<regex>`. Seven questions were added and 3 existing ones marked `blocked`: 51 questions, 67 answers.
- **9 Dec 2026, one chat per browser tab (section 4.6):**
  - **Why:** the history came from one conversation per student, shared by every tab, device and teammate signed in as that student. A real answer to "where can i find this info in the site" was about a graduation-plan question asked elsewhere, which the student's widget never showed.
  - **Server:**
    - New model `ChatbotChat` (collection `chatbotchats`): one document per chat.
    - `POST /messages` takes and returns `chatId`.
    - `GET` and `DELETE /chats/:chatId` replace `GET` and `DELETE /conversation`.
    - An unknown or foreign `chatId` starts a new chat.
    - The history window is unchanged (10 messages), now from the same chat only.
  - **Client:** `useChat` keeps the chat id per tab in `sessionStorage`. "Start over" became "New chat".
  - **Tests:** the API tests went from 11 to 14 and the widget tests from 6 to 8, all passing.
- **9 Dec 2026, Thinking Orbs and the assistant's steps (sections 4.1 and 4.7):**
  - **Why:** while it answered, the widget only showed a spinner and "Thinking…", for several seconds. The team chose [Thinking Orbs](https://libraries.dev/orbs) (Jakub Antalik's `thinking-orbs`, not the newer `@yogesharc/thinking-orbs`), with the real steps from the server and a different animation and words whenever a tool runs.
  - **Server:**
    - New `POST /messages/stream`: the same question and answer, sent as NDJSON with a line per step (`searching`, `thinking`, `tool` + activity), then `done`, or `error` after a failure. The JSON route is unchanged.
    - New `core/utils/ndjson.js` (`openNdjson`, `streamHandler`). `errorHandler` now gets its answers from `errorResponse(err)`, which the stream's error line reuses; every other response is unchanged.
    - `TOOL_ACTIVITY` / `toolActivity` in `chatbot.rules.js`; `withProgress` in `tools/index.js`; `answerQuestion` and `sendMessage` take an optional `onStep`. `agent.js` and the eval scripts are unchanged.
  - **Client:**
    - `thinking-orbs@0.3.2`, pinned exactly. Its tarball was read before installing it: no dependencies, no install scripts, no network or storage calls.
    - `api.stream`; `useChat` keeps the steps; `chatSteps.js` maps them to animations and words; `useShownStep` keeps each one on screen at least 0.8 s; the bubble and, when the panel is closed, the launcher show the orb.
  - **Measured on a sandbox with the real model:**
    - The lines arrive one by one, also through the Vite proxy. "What do I have tomorrow?" sent `searching` at 0.1 s, `thinking` at 5.7 s (the first search loads the embedding model), the schedule tool at 9.3 s and `thinking` 17 ms later, and the answer at 11.6 s.
    - In Chrome, each tool's words showed for about 0.8 s, with dark dots in light mode, light dots in dark mode and on the launcher, a still animation with reduced motion, and the full-screen panel on a phone.
  - **Tests:** rules 31 → 34, API 14 → 17, widget 8 → 10, and the new `client/src/lib/api.test.js` (4), all passing.
- **9 Dec 2026, `npm run dev` starts Chroma (section 6):**
  - **Why:** Chroma had to be started in its own terminal with `npm run chroma`. When it wasn't, the assistant quietly searched by words only, and the log told teammates to start a server they thought `npm run dev` already started.
  - **`scripts/dev.js`:** after the Stripe step and before the API, it starts `scripts/chroma.js` on `CHROMA_URL`'s host and port when that is on this computer and nothing answers there. It reuses a Chroma that already answers, and doesn't start one when another program holds the port. It shows only Chroma's warnings and errors, says when Chroma is running, warns while the index is missing, and stops Chroma with the API. A Chroma problem never stops the API.
  - `config/chatbot.js` now exports `DEFAULT_CHROMA_URL`, so `dev.js` reads `CHROMA_URL` the same way the assistant does.
  - **Checked on Windows** (a stand-in API, with Chroma data in a scratch folder): Chroma starts, its request logs are hidden, and it stops with the API. A second `npm run dev` reuses the first one's Chroma. A port held by another program, a remote `CHROMA_URL` and an invalid one each give their warning. With the real API, `npm run dev` reused the Chroma already running on port 8000.
- **9 Dec 2026, setup instructions for teammates' AI assistants:** new `docs/CHATBOT_SETUP_FOR_AI.md`, linked from section 6. An AI coding assistant follows it to install the chatbot's server and client packages, fill the chatbot block of `server/.env` (the human adds the OpenRouter key), start Chroma and build the index, with a check after each step, a troubleshooting table and a report for the human. Its check commands (`npm ls`, `npm run chroma -- --help`, the chatbot tests) were run on Windows x64 and give the output it describes.
- **11 Dec 2026, the Live plan in the chat, answers to click, and the side panel (sections 4.9, 4.10, 4.7):**
  - **Why:** a student who failed or dropped a course and asked what to do got general advice. The Live plan already works out a path deterministically; the assistant now presents that path, and the student acts on it by clicking (picking options, trying "what if", saving), not only by typing. Answers can also be tables, charts and diagrams, which need more room than the popup had.
  - **Server:**
    - `tools/livingPlan.tools.js` (3 tools, advising only, activity `plan`); `withCard` / `withCards`; `livingPlanForModel` and `dedupeCards` in `chatbot.rules.js`; `cards` in the answer, the stream's `done` line and the saved messages (`ChatbotChat.messages[].cards`).
    - `extractLinks` keeps `#ask` links; `looksLikeCode` lets chart and Mermaid blocks through; the topic check's prompt allows failed or dropped courses, "what if I fail", graduating on time, and asking for a table, chart or diagram.
    - The prompt allows Markdown, charts, diagrams and ask links, and has the Live plan rules for advising students; `maxTokens` 1024 → 2048; `sitePages.js` has the Live plan page.
  - **Client:**
    - `react-markdown`, `remark-gfm` and `mermaid` added. New `ChatMarkdown`, `ChatChart` + `chartSpec`, `MermaidDiagram`, `ChatActionsContext`, `LivingPlanCard`.
    - The Live plan page's parts moved to `livingPlanParts.jsx`, with `useLivingPlan` and `useWhatIf`; `CourseCard` and `SideBySide` take an optional `onAsk`, and `SideBySide` a compact mode.
    - The panel is a right side panel over the page. Fixed on the way: the "You said:" labels were positioned against the panel, which made it taller than the window, so focusing a button in a long answer scrolled the header away (`.chat-messages` is now their containing block); the advisor chat's `.chat-bubble` rule (`pages/messages/messages.css`) capped the assistant's bubbles at 80%.
  - **Tests:** server +17 (`chatbot.livingPlan.rules.test.js`, `chatbot.livingPlan.api.test.js`), client +12 (`ChatAnswers.test.jsx`, `LivingPlan.test.jsx`); the old "Markdown removed" widget test now checks bold stays bold. All chatbot tests pass, except two that came before this change (below).
  - **Eval sets:** 4 Live plan questions in `chatbot-eval.questions.json` (ask them as a seeded Live plan student, e.g. 52-2001 from `npm run seed:plan-recovery`) and 6 in `chatbot-guard-eval.questions.json`. `npm run chatbot:guard-eval`: **180 / 180 right**, with no allowed question refused.
  - **Checked in Chrome with the real model** (sandbox API on a throwaway replica-set database, Playwright): the panel docks right at 1440 px and is full screen at 390 px; "I failed a course. Will I still graduate on time?" showed the `plan` step, an answer matching the engine and a card whose graduation term equals the Graduation plan page's; picking an option, "what if", "Term by term", saving with confirmation (the advisor got "A student chose a recovery path") and "Ask why" all worked; a chart, a sortable table and a Mermaid diagram rendered and their clicks sent questions; no console errors other than the home page's known 404 for a student without a schedule.
  - **Not from this change:** `chatbot.rules.test.js` fails twice because the menu's new My exams page (`/my-exams`) has no entry in `sitePages.js`; `FilterMenu.test.jsx` fails 4 tests.
- **12 Dec 2026, actions: booking a study room and messaging the advisor (section 4.11):**
  - **Why:** students asked the assistant to book a room or to tell their advisor something, and it could only point to the page (room questions were even refused). The team decided the assistant may prepare both, and the student confirms on a card. The decisions: a button on the card with an inline confirm (not a typed "yes"); an editable draft (and asking for changes); group bookings by classmates' student IDs.
  - **Server:**
    - `ChatbotAction` (collection `chatbotactions`) and `actions/` (the manager and one file per kind).
    - 4 tools in `rooms.tools.js` and `messages.tools.js`.
    - `POST /actions/:actionId/confirm` and `/dismiss`; `getChat` shows each card's live state; `sendMessage` chooses a new chat's id before the agent runs.
    - New rules: `freeRoomsForModel`, `roomOptionsForModel`, `myBookingsForModel`, `proposalForModel`, `actionCard`, `actionStatus`, `actionOutcomeText`, `cardNote` (used by `trimHistory`). The study words now include rooms and messages.
    - Other modules: `room-bookings.service.checkBooking` is `createBooking`'s first half, moved out (its tests pass unchanged), and `conversations.service.checkAdvisorChat` is new (read-only).
    - `tools/common.js` now holds `checked` (moved from `livingPlan.tools.js`).
  - **Prompt and guard:**
    - The prompt says "you never act yourself" and gives the room flow (both types) and the message flow (advising).
    - The topic guard allows rooms and messages; the refusals list them.
    - `rulesSummary` has the study-room rules.
  - **Knowledge base:** 66 entries (2 new); three entries no longer say there is no chat with the advisor. `sitePages.js` has 3 more pages. Re-index with `npm run chatbot:index`.
  - **Client:** `ActionCard.jsx` (`action` cards in `ChatMessage`); `useChat.addAssistantMessage` given as `onActionDone`; `chatSteps.js` has `rooms` and `message`; the styles in `chatbot.css` (tokens only).
  - **Replacing and live notes** (found in the browser run): a new proposal replaces the chat's open one of the same kind, and the history notes give each card's live state (4.11).
  - **Tests:** server +33 (`chatbot.actions.rules.test.js` 16, `chatbot.actions.api.test.js` 17), client +10 (`ActionCard.test.jsx`); the tools tests list the new tools and check that `classmateIds` is the only input naming other people. All chatbot, room-booking and advisor-chat tests pass, except the two `/my-exams` failures from before.
  - **Benchmark:**
    - 8 new labelled dev questions (d193–d200), and the team's u25 relabelled from refused to "Booking a study room".
    - `npm run chatbot:bench -- --variants=B0,FINAL`: dev 97.8% → 97.9% (200 questions). All 8 new ones are found. The same 4 questions miss as before the change (d003, d163, d167, d170, checked by running the old knowledge base).
    - Re-indexed: 66 entries. Parity with the live retriever is 200/200.
  - **Checked in Chrome with the real model** (`openai/gpt-6-luna`; a sandbox API on a throwaway local database with a Resend stand-in; Playwright):
    - "Book me a study room tomorrow in slot 3, just for me" gave a card for C2.101, and the answer said it was not booked yet. "Book this room", then "Book C2.101 for you? You get a confirmation email.", then "Yes, book it": booked, the confirmation email captured, and the "Done: …" line shown.
    - "Tell my advisor I'm sick…" gave a polite draft to Dr. Hoda Samir. "Make it shorter" gave a new draft and marked the first one replaced. Editing on the card and Send sent the edited text.
    - "Did both go through?" was answered "Yes, both went through".
    - After a reload the cards show Booked and Sent, with no live button. Dark mode and the phone layout looked right.
    - A normal student asking to message an advisor was told they have none, and got no card.
    - The only failed requests were the known `/api/schedules/me` 404 (a student without a schedule) and the token refresh before login.
  - **Not run** (paid, waiting for the team's OK): `npm run chatbot:guard-eval` on the 9 new guard questions, and the 3 new end-to-end eval questions.
- **12 Dec 2026, Google Calendar in the chat (4.12):**
  - Two new tools for both student types: `get_my_google_calendar` (reads the main calendar and "GUC Schedule") and `propose_calendar_event` (a one-time event, added to "GUC Schedule" only after the student confirms on the card). New action kind `calendarEvent`.
  - The Google consent now also asks for `calendar.events.readonly`. The granted scopes are saved; `status` returns `canRead`; My schedule offers **Reconnect** to older connections.
  - `calendar-sync`: `listMyEvents`, `checkNewEvent`, `addEvent`; the rules `hasReadScope`, `toEventSummary`, `mergeEvents`, `buildOneOffEvent` and the range and time checks; `googleCalendar.service` gets `listEvents`, and `insertEvent` now also returns `htmlLink`.
  - Topic guard, system prompt, `sitePages.js` and the widget's step words updated.
  - Tests: calendar-sync rules +7, calendar-sync API +1 (and the scope and status checks updated), a new `chatbot.calendar.api.test.js` (9), actions rules +4, ActionCard +2.
  - **Browser run** (Playwright, the real model, a throwaway local DB, a fake Google for consent, tokens and the Calendar API):
    - My schedule showed **Reconnect** for an old connection, and the consent saved the read scope.
    - "What's on my calendar in the next 3 days?" listed the main calendar's events and the GUC class, without the private description.
    - "Am I free tomorrow at 3:30?" answered "not free: your dentist appointment runs 3–4".
    - A meeting with no end time got "What time should the meeting end?", with no card.
    - The quiz card added nothing until **Yes, add it**; then it was in "GUC Schedule" only, one-time, in Cairo time, with the Done line and the Google link. "Did it get added?" was answered yes. After a reload the cards kept their state (Added, not added).
    - **Fixed after the run:** for "every Sunday" the model said one-time only but prepared the first Sunday's card unasked. The prompt now says to ask first and to propose only after a yes; re-checked: it asked, and made one card after "Yes please".
  - **Not run** (paid, waiting for the team's OK): `chatbot:guard-eval` and end-to-end eval questions for the calendar. A real run with Google also waits for the read scope to be added in Google Cloud.
- **12 Dec 2026, exams and exam clashes in the chat (4.13):**
  - Six new tools: `get_my_exam_timetable` and `propose_exams_to_calendar` for both student types; `get_my_exam_clashes`, `get_exam_clash_options`, `propose_exam_clash_choice` and `propose_exam_clash_withdraw` for advising students. Three new action kinds: `examEvents`, `examClashChoice`, `examClashWithdraw`, with their cards in `ActionCard.jsx`.
  - `calendar-sync`: `checkNewEvents` and `addEvents` (several events at once, skipping those already added by their key); `buildOneOffEvent` takes `key` and `allDay`; `eventKeysOf` and `MAX_EVENTS_AT_ONCE` in the rules; `googleCalendar.service.listEvents` takes `privateExtendedProperty`.
  - `exams` (a fix to the pulled alternate-midterm change, 3ab4a14a): `describePlan` no longer fails on an alternate midterm arranged before it had a time, and `refreshArrangements` keeps the arranged duration.
  - Topic guard, system prompt, `TOOL_PAGES` and the widget's step words updated.
  - Tests: a new `chatbot.exams.rules.test.js` (12) and `chatbot.exams.api.test.js` (13), calendar-sync rules +3, exams rules +1, `chatbot.rules.test.js` updated for the new tools, ActionCard +5. Chatbot, exams, calendar-sync and planner server tests: 288/288; chatbot client tests: 48/48.
  - **Not run** (paid, waiting for the team's OK): `chatbot:guard-eval` and an end-to-end run with the real model.
- **12 Dec 2026, the panel closes on an outside press, and the name is VOTA (4.7):**
  - A press anywhere outside the side panel closes it (not on toasts, and the launcher still toggles it). Focus stays where the student pressed instead of jumping to the launcher.
  - The header reads **VOTA** / **Voice of the Advisely** (was "Vota" / "Advisely assistant"). The note under the question box reads "VOTA never changes anything by itself — it needs your confirmation before any action." The welcome line and the cards' "Ask VOTA…" labels use the same spelling.
  - The panel's screen-reader name is "VOTA, Voice of the Advisely" (was "Advisely assistant"), and the system prompt starts "You are VOTA (Voice of the Advisely)", so the model calls itself VOTA too.
  - Tests: ChatWidget +3. Chatbot client tests: 51/51.
