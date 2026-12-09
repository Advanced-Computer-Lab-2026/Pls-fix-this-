# Chatbot setup: instructions for an AI coding assistant

You are helping a teammate on the Advisely project (the GUC scheduling and advising system) set up the
students' help assistant (the chatbot) on their computer. Follow the steps in order. Run each command
yourself, compare its result with what is expected here, and stop and tell your human when a step says so.

**What you set up:**

- the chatbot's npm packages, in `server/` and `client/`;
- the chatbot's settings in `server/.env`;
- Chroma (the vector database that holds the assistant's knowledge base) and its index, built with a local
  embedding model.

**Rules for this task:**

- **Install only.** Don't change code, `package.json` files or package versions. The LangChain packages are
  pinned exactly on purpose. No `npm update`, `npm audit fix`, `--force` or `--legacy-peer-deps`.
- **Keep optional packages and install scripts on.** Don't use `--omit=optional`, `--no-optional` or
  `--ignore-scripts`: Chroma's server and the native parts of the embedding model come as optional,
  platform-specific packages.
- **Never write, print or commit an API key.** `server/.env` is git-ignored and stays out of commits. Only
  your human puts their OpenRouter key in it.
- **Don't commit anything.** If a `package-lock.json` changes after an install, leave it and mention it in
  your report.
- **Long-running commands:** `npm run dev` and `npm run chroma` keep running. Start them in the background
  or in a separate terminal, so they don't block you.
- Commands run from the repository root unless a step says `server/` or `client/`.

## 1. Check the starting point

1. **The chatbot code is there:** `server/src/modules/chatbot/` exists and `server/package.json` lists
   `langchain`. If not, stop: your human needs the branch with the chatbot (`MS3/Chatbot-agent-setup`,
   until it is merged into `main`). Don't switch branches or pull without their OK.
2. **Node.js 20.3 or newer:** `node --version` (the team uses 22). If it is older, stop and ask your human
   to install Node 22 LTS from nodejs.org.
3. **Platform:** `node -p "process.platform + '-' + process.arch"`.

   | Result | Chroma |
   | --- | --- |
   | `win32-x64`, `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64` | Runs from npm. No Docker, no Python. |
   | Anything else (for example `win32-arm64`, Windows on ARM) | Needs Docker (step 5). |

   Alpine and other musl Linux systems also need Docker: Chroma's npm server is built for glibc.

## 2. Install the server packages

In `server/`:

```bash
npm install
```

Besides the JavaScript packages, this downloads native parts for this computer: `onnxruntime-node` (runs
the embedding model), `sharp`, and Chroma's server (`chromadb-js-bindings-<platform>`).

On Linux x64 only, `onnxruntime-node`'s install step may try to download CUDA files from GitHub. If the
install fails or hangs there, run `ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm install` instead: the chatbot
doesn't use the GPU.

**Check**, in `server/`:

```bash
npm ls langchain @langchain/core @langchain/openrouter chromadb @huggingface/transformers
npm run chroma -- --help
```

- The first command must show `langchain@1.6.10`, `@langchain/core@1.5.2`, `@langchain/openrouter@0.4.27`,
  `chromadb@3.5.x` and `@huggingface/transformers@3.8.x`, with no `missing` or `invalid`.
- The second prints Chroma's help (`Usage: chroma run [OPTIONS] [CONFIG_PATH]`) and exits. If it says
  `Chroma has no server for <platform>` or `chromadb-js-bindings-… is not installed`, this computer needs
  Docker for Chroma (step 5).

## 3. Install the client package

In `client/`:

```bash
npm install
npm ls thinking-orbs
```

It must show `thinking-orbs@0.3.2`, the assistant's waiting animation.

## 4. Settings in `server/.env`

`server/.env` already holds the team's other settings (database, email, payments). If it doesn't exist,
stop and ask your human for it: those values are not in the repository.

Make sure these four lines are in it. Add the missing ones and keep any value already set:

```bash
OPENROUTER_API_KEY=
CHATBOT_MODEL=openai/gpt-6-luna
CHROMA_URL=http://localhost:8000
CHATBOT_EMBEDDING_MODEL=Xenova/multilingual-e5-small
```

- **`OPENROUTER_API_KEY`** is for your human to fill in. Tell them to:
  - create a key at openrouter.ai, under Settings → API Keys. The account needs a little credit: a question
    costs about 0.1 US cent;
  - paste it after the `=` in `server/.env` themselves, not into the chat;
  - turn off, in Settings → Privacy, the providers that may train on prompts: students' grades pass
    through.
- **`CHATBOT_MODEL`** is the team's current model. Another model must support tool calling.
- **Without the key or the model,** the rest of the app works, and the assistant answers 503 "The assistant
  is not set up on this server yet". The next step doesn't need them.

## 5. Start Chroma and build the index

In `server/`, in the background:

```bash
npm run dev
```

`npm run dev` starts the API, the Stripe CLI (for card payments) and Chroma. Wait for one of these lines:

- `[dev] Chroma is running at http://localhost:8000 (data in server/chroma-data/).`
- `[dev] Chroma is already running at http://localhost:8000, so the help assistant uses that one.`

**Expected warnings:**

- `[dev] Chroma has no index yet…` is expected before the first index.
- Warnings about Stripe (the CLI not installed, the key not set) don't concern the chatbot: ignore them.

**Other ways to run Chroma:**

- **Chroma without the API:** run `npm run chroma` in the background instead.
- **Never `npx chroma run`:** chromadb's own command stops with "Only ARM64 is supported" on Windows x64.
  `npm run chroma` starts the same server in a way that works.
- **With Docker** (the platforms in step 1 that need it): run
  `docker run -d --name advisely-chroma -p 8000:8000 chromadb/chroma` before `npm run dev`, which then uses
  it. The index lives in the container, so build it again if the container is removed.

Then, in a second terminal in `server/`:

```bash
npm run chatbot:index
```

- **Expected last line:** `Done: "advisely-kb" holds 64 entries (…)`.
- **The first run downloads the embedding model** (about 113 MB, from huggingface.co), so it can take a
  few minutes. The model is cached in `server/node_modules/@huggingface/transformers/.cache/`. Deleting
  `node_modules`, which `npm ci` also does, downloads it again.
- **The index is saved in `server/chroma-data/`.** That folder is git-ignored, so every teammate builds
  their own, and it stays there across restarts.
- **Build the index again** after any change to `server/src/modules/chatbot/knowledge/kb/*.md`, including
  a change you pull, and after changing `CHATBOT_EMBEDDING_MODEL`.

## 6. Check that it works

In `server/`:

```bash
node --test tests/chatbot.rules.test.js tests/chatbot.kb.test.js
```

Every test must pass. They need no database, key or Chroma.

Once your human has added the key, restart `npm run dev`: the API reads `server/.env` only when it
starts. Then ask them to:

1. sign in as a student;
2. open the assistant (the "Advisely assistant" button);
3. ask "How do I pay for extra hours?".

The server terminal must not show `[chatbot] Searching the knowledge base by words only`.

## Troubleshooting

| What you see | Why | Fix |
| --- | --- | --- |
| `[chatbot] Searching the knowledge base by words only: Failed to connect to chromadb…` | Chroma isn't running. | Start `npm run dev` or `npm run chroma`. The API tries Chroma again a minute later, by itself. |
| `[chatbot] Searching the knowledge base by words only: The requested resource could not be found…`, or `[dev] Chroma has no index yet` | The index was never built. | `npm run chatbot:index` |
| `Indexing failed: …` then `Is Chroma running?` | Chroma isn't running. | Start it (step 5), then index again. |
| `[dev] Another program answers at http://localhost:8000…` | Another program uses port 8000. | Stop that program, or set `CHROMA_URL=http://localhost:8001` in `server/.env` and restart `npm run dev`. The data folder doesn't change, so the index is kept. |
| `Only ARM64 is supported` | chromadb's own `chroma` command was used. | Use `npm run chroma` or `npm run dev`. |
| `Chroma has no server for <platform>`, or `chromadb-js-bindings-… is not installed` | No Chroma server for this computer, or the install skipped optional packages. | Run `npm install` again in `server/` without `--omit=optional`. If it still fails, use Docker (step 5). |
| 503 `The assistant is not set up on this server yet` | `OPENROUTER_API_KEY` or `CHATBOT_MODEL` is empty. | Your human adds them; then restart `npm run dev`. |
| 503 `The assistant is not installed on this server (missing …)` | The server packages aren't installed. | `npm install` in `server/` |
| The index stops while downloading the model | huggingface.co can't be reached. | Retry. Some networks block it: try another network. |

More details are in `docs/CHATBOT_IMPLEMENTATION.md`, section 6.

## Report to your human

When you are done, tell them:

- the Node version and platform, and whether Chroma runs from npm or Docker;
- the versions `npm ls` showed, in `server/` and `client/`;
- the index's last line (it should say 64 entries);
- the test result;
- whether `OPENROUTER_API_KEY` is still empty, so they know to add it;
- anything that failed, and any `package-lock.json` that changed.
