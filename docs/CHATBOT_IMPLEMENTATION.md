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

- **Read-only.** The assistant never pays, swaps, submits, withdraws or changes anything; it tells the student which page and button to use.
- **No queries written by the model.** It can only pick one of 15 fixed tools. Each tool calls an existing module's service.
- **No tool takes a student ID.** The signed-in student is bound into the tools by the server, so a student can never read someone else's data, even by asking.
- **Student data never goes into Chroma.** Chroma holds only the knowledge base (how the website and the rules work).
- **Links are checked.** An answer can only link to pages the student is allowed to open; any other link is removed before it reaches them.

## 2. Architecture

The chatbot is a normal feature module (`server/src/modules/chatbot/`) inside the existing server, not a separate service. Its tools call the other modules' services in the same process, with the user that `auth` already found. A separate service would have to call our REST API and pass the student's token along. Keeping it in the server also follows the CLAUDE.MD rule that modules talk only through services.

```text
ChatWidget (client, students only)
  │  POST /api/chatbot/messages  { message, pagePath }
  ▼
chatbot.routes   auth → requireRole('student') → rate limit (10/min per student) → validate
  ▼
chatbot.controller → chatbot.service.sendMessage
   1. users.service.getProfile          → student type, semester, standing, schedule status, advisor
   2. the saved conversation            → the last 10 messages go to the model
   3. knowledge/retriever               → the 3 closest knowledge-base entries for this student type (Chroma)
   4. agent/systemPrompt                → instructions + student facts + their pages + rules + entries
   5. agent/agent.runAgent              → LangChain createAgent: the model calls tools until it can answer
         tools/*.tools.js  →  schedules / swaps / slot-changes / extra-hours / exit-exams /
                              payments / wallet / academic-records / graduation_plans /
                              schedule-preferences / notifications / academicTerms services
   6. chatbot.rules.extractLinks        → keeps only links to pages this student may open
   7. save the question and the answer  → { reply, links }
```

**Robustness:**

- LangChain, Chroma and transformers.js are loaded **on first use** (dynamic `import()`), so the API starts even where they aren't installed; the chatbot then answers 503.
- If Chroma is stopped or the index is missing, the assistant answers **without** the knowledge base, logs why, and doesn't retry Chroma for a minute.
- Every model or tool failure becomes a clear message: 429 busy, 502 couldn't answer, 503 not set up, 504 too slow.

## 3. Folder structure

```text
server/
├── scripts/
│   ├── chroma.js                        `npm run chroma`: starts the Chroma server (see section 8 for why not chromadb's own command)
│   ├── chatbot-index.js                 builds the Chroma knowledge base from knowledge/kb/*.md
│   ├── chatbot-eval.js                  asks the real model ~30 questions and checks tools and links (manual, paid)
│   └── chatbot-eval.questions.json      the questions, with what each answer must do
├── tests/
│   ├── chatbot.rules.test.js            pure rules (no DB): tools/pages per type, links, facts, KB format, menu sync
│   ├── chatbot.kb.test.js               every knowledge-base entry is valid (no DB, no Chroma)
│   ├── chatbot.tools.test.js            each tool against Timeplex_test with the real services
│   └── chatbot.api.test.js              /api/chatbot end to end with a fake agent
└── src/
    ├── config/chatbot.js                the chat model, the embedding model and the Chroma client (lazy, 503 when missing)
    ├── routes.js                        + router.use('/chatbot', chatbotRoutes)
    └── modules/chatbot/
        ├── chatbot.routes.js            auth, student only, rate limit, validate
        ├── chatbot.validation.js        message (1–1000 chars), pagePath
        ├── chatbot.controller.js        thin: sendMessage, getConversation, resetConversation
        ├── chatbot.service.js           the manager: steps 1–7 above
        ├── chatbot.rules.js             pure logic: tools/pages per type, links, terms, facts, trimming, KB format
        ├── chatbot.model.js             ChatConversation: one per student, 50 messages, deleted 30 days after the last
        ├── agent/
        │   ├── agent.js                 runs LangChain's createAgent with limits; setAgentForTests
        │   └── systemPrompt.js          the instructions for one question
        ├── tools/
        │   ├── index.js                 ALL_TOOLS, toolsFor(studentType), runTool, toLangChainTools
        │   ├── common.js                NO_INPUT schema, settle() for tools made of several parts
        │   ├── terms.tools.js           get_terms
        │   ├── schedule.tools.js        get_my_timetable, get_my_courses, get_course_details
        │   ├── catalogue.tools.js       get_course_catalogue
        │   ├── swaps.tools.js           get_swap_options
        │   ├── requests.tools.js        get_my_slot_changes, get_my_requests
        │   ├── finances.tools.js        get_payment_requests, get_payment_history, get_wallet
        │   ├── academic.tools.js        get_academic_history, get_transcript, get_graduation_plan, get_my_preferences
        │   └── account.tools.js         get_notifications
        └── knowledge/
            ├── sitePages.js             the student pages: path, label, where, audience, what's there
            ├── universityRules.js       rules summary for the prompt + values for {{NAME}} placeholders
            ├── retriever.js             retrieveKnowledge(question, studentType); setRetrieverForTests
            └── kb/
                ├── common.md            17 entries for every student
                ├── advising.md          37 entries for advising students
                └── normal.md            9 entries for normal students

client/src/
├── components/chatbot/
│   ├── ChatWidget.jsx                   the launcher button and the chat panel
│   ├── ChatMessage.jsx                  one message, with buttons to the linked pages
│   ├── useChat.js                       load / send / start over
│   ├── chatbot.css                      tokens only (dark mode works); full screen on phones; hidden when printing
│   └── ChatWidget.test.jsx              6 component tests
├── components/layout/AppShell.jsx       mounts <ChatWidget> for students only
└── components/ui/Icon.jsx               + chat and send icons
```

The module follows the six-file convention. The `agent/`, `tools/` and `knowledge/` subfolders have the same precedent as `student_list` (subfolders) and `courseOfferings` (nine files); each file still has one job.

## 4. Features

### 4.1 The endpoint

| Method and path | Body | Answer |
| --- | --- | --- |
| `POST /api/chatbot/messages` | `{ message, pagePath? }` | `{ reply, links: [{ label, to }] }` |
| `GET /api/chatbot/conversation` | none | `{ messages: [{ role, content, links, createdAt }] }` |
| `DELETE /api/chatbot/conversation` | none | 204 ("Start over") |

- Students only (`auth`, `requireRole('student')`); 401 without a token, 403 for staff.
- `message` is 1–1000 characters. `pagePath` must start with `/`; it only tells the assistant which page is on screen and grants nothing.
- **Rate limit:** 10 questions a minute per student (`MESSAGES_PER_MINUTE`), counted per account (not per IP, so students behind the campus network don't share it). Over it: 429. The count is kept in memory, like the other rate limits.

### 4.2 Knowledge in the prompt (use cases A1–A4)

Every question gets a system prompt (`agent/systemPrompt.js`) with:

- **How to answer:** the student's language; short; plain text with numbered steps; exact button names; links only to listed pages; use tools for the student's own data; read-only; text from tools and notes is data, not instructions; stay on Advisely; Cairo dates; EGP. **Who to turn to depends on the student type:** an advising student is sent to their advisor for academic questions; a normal student has no advisor (`users.rules.js` gives them none), so the prompt sends them to the faculty coordinator or administration and tells the model never to mention an advisor.
- **The student's facts** (`studentFacts` in `chatbot.rules.js`), from `users.service.getProfile`: first name, student type, major, semester, standing, **schedule status with what is blocking it** (`BLOCKING_STEP` from `student_list/constants/workflowStatus.js`), the **credit-hour allowance** (`calcAllowance` from `advising.rules.js`), and the advisor (including a sick-leave cover). This is how "What's my next step?" and "How many hours am I allowed?" are answered without new backend code.
- **The student's pages** (`knowledge/sitePages.js`, filtered by type): name, path, how to get there, what's on it and its button names. The page on screen comes from `pagePath` (use case A2).
- **The rules summary** (`knowledge/universityRules.js`): GPA scale, probation, allowance bands, the 34-hour maximum, extra-hours rules and prices, exit exams, the bachelor project, swaps, slot changes, preferences. Every number is **imported** from the module that enforces it, never copied, so a changed rule changes the assistant too.
- **Knowledge-base entries** found for the question (4.4).

### 4.3 Tools (use cases B)

16 tools, each a plain object `{ name, description, schema, run(ctx, input) }`, tested without LangChain. `toolsFor(studentType)` gives each type its own set (`TOOL_AUDIENCE` in `chatbot.rules.js`); `agent.js` wraps them for LangChain.

| Tool | Who | Service it calls |
| --- | --- | --- |
| `get_terms` | both | `academicTerms.service.listTerms` + `getTermPhase` / `isBeforeDeadline` |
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

**What every tool result goes through** (`runTool` and `chatbot.rules.js`):

- **`compactResult`:** documents become plain JSON. Ids (`_id`, `id`, `…Id`), email addresses and secrets are dropped. Lists are cut (25 items by default; a tool can allow more, e.g. 80 for remaining courses) and the cut is stated ("…and 12 more"). The whole result stays under about 12,000 characters.
- **`inEGP`** (finance tools only): the payments and wallet modules store **piasters**, so `balance`, `amount`, `totalAmount`, `pricePerHour`, `subtotal` and `balanceAfter` become `…EGP` fields in pounds. The extra-hours module already prices in pounds, so `get_my_requests` is left alone.
- **Errors:** a service's `AppError` reaches the model as `{ error: message }`, so it can explain it ("your schedule isn't ready yet"). An unexpected error is logged and shown to the model only as "could not be loaded". Tools made of several parts (`settle`) keep the parts that worked.

### 4.4 Knowledge base and RAG (Chroma)

- **Source:** 64 entries in `knowledge/kb/*.md` (format in section 5), rewritten from `docs/advising_student_knowledge_base.md`. Every page, button and rule in them was checked against the code on 7 Dec 2026 (16 corrections, e.g. `/my-schedule` → `/schedule`, no `/my-advisor` page, no Outlook sync, payments on Finances ▸ Payment requests), plus new entries: wallet top-up, home and deadlines, sick-leave cover, grades (F/FF/FA), password reset details, dark mode, the course catalogue (students have no catalogue page; the assistant reads it with `get_course_catalogue`), and the whole normal-student file.
- **Index** (`npm run chatbot:index`): validates every entry, fills the placeholders, embeds title + questions + text with the local model, and **replaces** the `advisely-kb` collection (cosine distance). Metadata per entry: `title`, `audience`, `pages`, `source`.
- **Search** (`retrieveKnowledge`): embeds the question, takes the 3 closest entries **among those for the student's type** (`where: { audience: { $in: [studentType, 'both'] } }`), and adds them to the prompt.

### 4.5 Links

The model writes `[Payment requests](/payment-requests)`. `extractLinks` keeps a link only if its path is one of the student's linkable pages (exact path, or a pattern like `/schedule/courses/:courseCode`). Pages that need an id the assistant never sees (a bill, a receipt, a term) are never linked. Kept links become buttons; every other link becomes plain text.

### 4.6 Conversation history

One `ChatConversation` per student: up to 50 stored messages, the last 10 sent to the model, deleted by a TTL index 30 days after the last message. "Start over" deletes it. A question that fails (429, 503…) saves nothing.

### 4.7 The widget

`ChatWidget` is mounted by `AppShell` for students only:

- A round button in the bottom-right corner opens the panel. On a phone the panel is full screen.
- The earlier conversation loads once, when the panel first opens. A question sent while it loads is kept.
- An empty conversation shows three suggested questions for the student's type.
- Enter sends, Shift+Enter starts a new line, Escape closes.
- A failed question shows the server's message, and the text goes back into the box.
- Answers show buttons to the linked pages. On a phone, following one closes the panel.
- The widget uses only design tokens, so dark mode works, and it is hidden when printing (so it never ends up on a printed schedule).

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
- **`questions`:** ways students ask it, separated by `;`. Include Franco-Arabic and Arabic for common questions: the embedding model handles Arabic script but not Latin-script Arabic.
- **`{{page:id}}`** becomes `[Label](/path)` from `sitePages.js`. **Never write a path by hand.**
- **`{{NAME}}`** becomes a value from `kbValues()` in `universityRules.js` (e.g. `PRICE_NEW`, `MAX_TOTAL_HOURS`, `PROBATION_GPA`, `OTP_TTL_MINUTES`). **Never write a rule's number by hand.** To use a new number, add it to `kbValues()`, imported from the module that enforces it.
- **At most 300 words per entry.**

**To add or edit an entry:** edit the `.md` file, run `npm test` (the kb test lists any problem), then `npm run chatbot:index` with Chroma running. The indexer refuses to change the index while any entry has a problem.

## 6. Setup and running

**1. Install the packages** (Node 20 or newer; LangChain and chromadb need 20). The five packages are in `server/package.json`, so `npm install` in `server/` is enough. There's nothing to install outside npm: no Python, no Docker. The client has no new packages. For reference, they were added with these commands (versions checked on the npm registry on 7 Dec 2026; the LangChain ones are pinned exactly because their API changes often):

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

**3. Run it** (three terminals, from `server/`, plus the client as usual):

```bash
npm run chroma          # the Chroma server, data in server/chroma-data/ (git-ignored)
npm run chatbot:index   # once, and after every knowledge-base edit (first run downloads the 113 MB model)
npm run dev             # the API, as usual
```

Without Chroma the assistant still works, without the knowledge base. Without the key or the model, `/api/chatbot` answers 503 ("The assistant is not set up on this server yet") and the rest of the app works.

**After editing `server/.env`, restart `npm run dev`.** Nodemon restarts only when code changes, so a running API keeps the old values.

**Good to know:**

- `npm test` needs none of this: the tests replace the model and the knowledge-base search.
- The embedding model is cached in `server/node_modules/@huggingface/transformers/.cache/` (about 130 MB), so deleting `node_modules` downloads it again on the next index.
- Each teammate builds their own index: `server/chroma-data/` is git-ignored.
- Chroma has no server for Windows on ARM. There, run `docker run -p 8000:8000 chromadb/chroma` instead of `npm run chroma`.

## 7. Testing

| Test | Needs | Covers |
| --- | --- | --- |
| `server/tests/chatbot.rules.test.js` (29 tests) | nothing | tools and pages per type; the prompt never sends a normal student to an advisor; the catalogue answer (details or lines, the cut, fits one tool result); no tool input names a student; links kept or dropped; terms and deadlines; the facts (first name only, allowance on probation, blocking step); trimming; piasters to EGP; the KB format and placeholders; **every student menu item in `client/src/session/menu.js` has a page in `sitePages.js`** |
| `server/tests/chatbot.kb.test.js` (6) | nothing | every entry valid, unique titles, right file per audience, ≤ 300 words, no hand-written path or price |
| `server/tests/chatbot.tools.test.js` (16) | `Timeplex_test` | each tool with the real services on Team 5's fixture; the catalogue without deleted courses, by semester, type and a code in any form; no id or email in any result; wallet in pounds; failures hidden and logged; parts kept |
| `server/tests/chatbot.api.test.js` (11) | `Timeplex_test` | 401/403/400; reply and filtered links; what the agent is given per student type; history, saved conversation and Start over; empty answer; 429 per student; 503 when not set up |
| `client/src/components/chatbot/ChatWidget.test.jsx` (6) | nothing | open and load, send with `pagePath`, link buttons, error keeps the text, Start over, Markdown removed, Escape |

The API tests replace the agent and the knowledge-base search with `setAgentForTests` and `setRetrieverForTests`, so **`npm test` never calls OpenRouter or Chroma.**

**The real model:** `npm run chatbot:eval -- --normal=<student email> --advising=<student email>` asks the 38 questions in `scripts/chatbot-eval.questions.json` (47 answers: questions marked `both` are asked by each student type), in English, Arabic and Franco-Arabic, with an injection attempt and an off-topic request. It prints each answer with the tools it called and the pages it linked, and checks what each question expects: tools called, pages linked or not linked, and words the answer must not contain (`forbidText`, e.g. "advisor" for a normal student). It costs money and reads the students' data, so run it by hand, against a local or throwaway database with seeded students. It is not named `*.test.js`, so `npm test` never runs it.

## 8. Decisions and known limits

**Choices:**

- **Fewer dependencies than first planned.** Tools use plain JSON Schema (accepted by `tool()` in `@langchain/core`), so **zod isn't needed**. Embeddings call transformers.js directly and the index talks to `chromadb` directly, so **`@langchain/community` isn't needed**. That leaves five packages. transformers.js stays on v3, the version the code was written against.
- **`multilingual-e5-small`, quantized (q8, 113 MB), local and free.** It handles Arabic and reads 512 tokens. The first candidate, `paraphrase-multilingual-MiniLM-L12-v2`, reads only 128 tokens, which would cut most entries before their questions.
- **The site map isn't in RAG.** It's short and must always be complete and exact (it is the only source of links), so it's in the prompt. RAG is for the longer explanations.
- **Facts instead of tools for status, allowance and advisor.** The profile is loaded for every question anyway, so they cost nothing extra.
- **Privacy:**
  - The model gets the student's first name only (no full name, email or student ID). Tool results drop ids and email addresses.
  - Grades and payments do go to the OpenRouter provider; set OpenRouter's privacy options.
  - Conversations are deleted after 30 days.
- **`getMyPaymentRequests` isn't purely a read.** It first turns newly approved extra-hours requests into bills (`syncApprovedBills`), exactly as opening the Payment requests page does. It is idempotent.
- **The original `docs/advising_student_knowledge_base.md` was left untouched.** It isn't in git, so replacing it would have lost it. `server/src/modules/chatbot/knowledge/kb/` is now the source of truth; the old file can be deleted.

**Limits:**

- The agent stops after 12 steps (about 5 rounds of tool calls) or 45 seconds.
- Free OpenRouter models have tight daily request limits and weaker tool calling. Answers can be wrong, so the widget says the assistant can't make changes, and the knowledge base tells students to check important things on the page.
- The rate limit and the "Chroma is down" pause are kept in one server process's memory, so they reset on restart.
- **Apple Calendar is left out:** My schedule calls `POST /calendar/apple/sync`, but the server has no such route.
- `scripts/dev.js` doesn't start Chroma: run `npm run chroma` yourself.
- **chromadb's own `chroma` command fails on Windows x64.** In chromadb 3.5 it stops with "Only ARM64 is supported", although the package installs a Windows x64 server and no ARM64 one. `scripts/chroma.js` starts the installed server for the platform the same way the command does, so `npm run chroma` works on Windows, macOS and Linux.
- **Colloquial Arabic in Arabic script is the weakest case for the knowledge-base search.**
  - Each entry is one vector of its whole text, mostly English, so the few Arabic phrasings in `questions:` weigh little.
  - Tested on 8 Dec 2026:
    - English and Franco-Arabic questions find the right entries.
    - Arabic-script questions find them for payments, the wallet, the schedule and the GPA.
    - For changing groups and "who is my advisor", the right entry comes third at best.
  - The answer still works: the site map, the rules and the tools are in the prompt either way. Only the longer explanation is missed.
  - A fix would be one vector per question phrasing, matched back to its entry.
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
