// `npm run dev`: the API under nodemon, plus what it needs next to it locally:
//   - the Stripe CLI forwarding Stripe's webhooks to it, so card payments work locally without
//     `stripe login` or copying a webhook secret by hand;
//   - Chroma, the server holding the help assistant's knowledge base (scripts/chroma.js, the same
//     server as `npm run chroma`).
//
// 1. Reads STRIPE_SECRET_KEY, PORT and CHROMA_URL from server/.env (the shell's own values win).
// 2. Starts Chroma when CHROMA_URL is on this computer and no Chroma answers there yet. One that is
//    already running (`npm run chroma`, Docker) is used as it is. Chroma logs every request, so only
//    its warnings and errors are shown.
// 3. Asks the Stripe CLI for its webhook signing secret (`stripe listen --print-secret`).
// 4. Starts the API with that secret as STRIPE_WEBHOOK_SECRET, and `stripe listen --forward-to` it.
//
// Without the Stripe CLI or a test key, it warns and starts the API without it (card payments then stay
// Pending, everything else works). If Chroma can't start, it warns and the assistant searches its
// knowledge base by words only. `npm run dev:api` always starts the API alone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import path from 'node:path';
import dotenv from 'dotenv';
import { DEFAULT_CHROMA_URL, KB_COLLECTION } from '../src/config/chatbot.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(serverDir, '.env');

// server/.env is only read here, never loaded into this process's environment: the API loads it
// itself on every nodemon restart, so edits to it keep taking effect
const fileEnv = existsSync(envFile) ? dotenv.parse(readFileSync(envFile)) : {};
const setting = (name) => process.env[name] || fileEnv[name];

const port = setting('PORT') || 5000;
const stripeKey = setting('STRIPE_SECRET_KEY');
const forwardTo = `localhost:${port}/api/gateway/webhook`;
// The only events the gateway handles (gateway.service.js HANDLERS)
const EVENTS = 'payment_intent.succeeded,payment_intent.payment_failed';
const INSTALL_HINT = 'Install it with: winget install Stripe.StripeCli (Windows) or brew install stripe/stripe-cli/stripe (macOS), then open a new terminal.';

const warn = (message) => console.warn(`\x1b[33m[dev] ${message}\x1b[0m`);
const info = (message) => console.log(`\x1b[36m[dev] ${message}\x1b[0m`);

// The Stripe CLI: `stripe` on the PATH, or on Windows where winget puts it. A terminal (or VS Code)
// opened before the CLI was installed does not have winget's folder on its PATH yet.
const WINGET_STRIPE = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'stripe.exe');
const onPath = spawnSync('stripe', ['--version'], { encoding: 'utf8' });
const stripeCli = !onPath.error ? 'stripe' : WINGET_STRIPE && existsSync(WINGET_STRIPE) ? WINGET_STRIPE : 'stripe';

// The Stripe CLI's environment: the key from server/.env, so no `stripe login` is needed
const stripeEnv = { ...process.env, STRIPE_API_KEY: stripeKey };

// The webhook signing secret the CLI signs forwarded events with, or null (with a warning) when the
// CLI cannot be used
function stripeWebhookSecret() {
  if (!stripeKey) {
    warn('STRIPE_SECRET_KEY is not set in server/.env, so card payments are off. Starting the API without Stripe.');
    return null;
  }
  if (!stripeKey.startsWith('sk_test_')) {
    warn('STRIPE_SECRET_KEY must be a test key (sk_test_...). Starting the API without the Stripe CLI.');
    return null;
  }
  const result = spawnSync(stripeCli, ['listen', '--print-secret'], { env: stripeEnv, encoding: 'utf8', timeout: 30_000 });
  if (result.error?.code === 'ENOENT') {
    warn(`The Stripe CLI is not installed, so card payments will stay Pending. ${INSTALL_HINT}`);
    return null;
  }
  const secret = result.stdout?.match(/whsec_[A-Za-z0-9]+/)?.[0];
  if (!secret) {
    const reason = (result.stderr || result.error?.message || 'no secret printed').trim();
    warn(`The Stripe CLI could not start (${reason}). Starting the API without it.`);
    return null;
  }
  return secret;
}

const children = new Set();
let stopping = false;

function start(command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', cwd: serverDir, ...options });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exit(code);
}

// ---------- Chroma ----------

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const CHROMA_PROBE_TIMEOUT_MS = 1500;
const CHROMA_START_TIMEOUT_MS = 30_000;
const CHROMA_KEPT_LINES = 15;
const WORDS_ONLY = 'the help assistant searches its knowledge base by words only';

// CHROMA_URL as { origin, host, port } when it is on this computer, so this script may start it;
// else null. Read the way src/config/chatbot.js reads it (no port means 8000).
function localChroma() {
  let url;
  try {
    url = new URL(setting('CHROMA_URL') || DEFAULT_CHROMA_URL);
  } catch {
    warn(`CHROMA_URL in server/.env is not a URL, so Chroma is not started and ${WORDS_ONLY}.`);
    return null;
  }
  if (url.protocol !== 'http:' || !LOCAL_HOSTS.has(url.hostname)) {
    info(`The help assistant uses the Chroma server at ${url.origin} (CHROMA_URL), so none is started here.`);
    return null;
  }
  const port = Number(url.port) || 8000;
  return { origin: `http://${url.hostname}:${port}`, host: url.hostname.replace(/^\[|\]$/g, ''), port };
}

// The HTTP status of GET /api/v2<route> at this address, or null when nothing answers
async function chromaStatus(origin, route) {
  try {
    const response = await fetch(`${origin}/api/v2${route}`, { signal: AbortSignal.timeout(CHROMA_PROBE_TIMEOUT_MS) });
    await response.body?.cancel();
    return response.status;
  } catch {
    return null;
  }
}

const chromaAnswers = async (origin) => (await chromaStatus(origin, '/heartbeat')) === 200;

// Warns when the knowledge base was never indexed into this Chroma (a new server/chroma-data/)
async function warnIfNotIndexed(origin) {
  const status = await chromaStatus(origin, `/tenants/default_tenant/databases/default_database/collections/${encodeURIComponent(KB_COLLECTION)}`);
  if (status === 404) {
    warn(`Chroma has no index yet, so ${WORDS_ONLY}. Build the index once, in another terminal in server/: npm run chatbot:index`);
  }
}

// Shows only Chroma's warnings and errors: it logs every request at INFO, over several lines each.
// Returns its last lines, to explain an early exit.
function showChromaProblems(child) {
  const lastLines = [];
  let level = null; // the level of the log event being printed, which goes on over the next lines
  const onLine = (raw) => {
    const line = stripVTControlCharacters(raw).trimEnd();
    if (!line.trim()) return;
    lastLines.push(line);
    if (lastLines.length > CHROMA_KEPT_LINES) lastLines.shift();
    const event = line.match(/^\s*\d{4}-\d\d-\d\dT\S+\s+(TRACE|DEBUG|INFO|WARN|ERROR)\b/);
    if (event) level = event[1];
    if (level === 'WARN' || level === 'ERROR') console.warn(`\x1b[33m[chroma]\x1b[0m ${line}`);
  };
  createInterface({ input: child.stdout }).on('line', onLine);
  createInterface({ input: child.stderr }).on('line', onLine);
  return lastLines;
}

const isRunning = (child) => child.exitCode === null && child.signalCode === null;

// True once Chroma answers; false if it stops or takes too long
async function chromaStarted(origin, child) {
  const deadline = Date.now() + CHROMA_START_TIMEOUT_MS;
  while (isRunning(child) && Date.now() < deadline) {
    if (await chromaAnswers(origin)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

// Starts Chroma (scripts/chroma.js) unless CHROMA_URL is elsewhere or a Chroma already answers there.
// Resolves once that is decided; the server finishes starting in the background. A Chroma problem
// never stops the API: without Chroma the help assistant searches by words only.
async function startChroma() {
  const chroma = localChroma();
  if (!chroma) return;
  const heartbeat = await chromaStatus(chroma.origin, '/heartbeat');
  if (heartbeat === 200) {
    info(`Chroma is already running at ${chroma.origin}, so the help assistant uses that one.`);
    await warnIfNotIndexed(chroma.origin);
    return;
  }
  // On Windows a second server on a taken port starts without an error but never gets a request
  if (heartbeat !== null) {
    warn(
      `Another program answers at ${chroma.origin} and it is not a Chroma server the help assistant can use, so Chroma ` +
        `is not started and ${WORDS_ONLY}. Stop that program, or put another port in CHROMA_URL in server/.env.`
    );
    return;
  }

  const script = path.join(serverDir, 'scripts', 'chroma.js');
  const child = start(process.execPath, [script, '--host', chroma.host, '--port', String(chroma.port)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lastLines = showChromaProblems(child);
  child.on('exit', (code) => {
    if (stopping) return;
    const output = lastLines.length ? ` Its last output:\n${lastLines.join('\n')}` : '';
    warn(`Chroma stopped (exit code ${code}), so ${WORDS_ONLY}. Restart npm run dev, or run npm run chroma in another terminal.${output}`);
  });

  chromaStarted(chroma.origin, child).then(async (started) => {
    if (started) {
      info(`Chroma is running at ${chroma.origin} (data in server/chroma-data/).`);
      await warnIfNotIndexed(chroma.origin);
    } else if (isRunning(child)) {
      warn(
        `Chroma did not answer at ${chroma.origin} within ${CHROMA_START_TIMEOUT_MS / 1000} s, so ${WORDS_ONLY} until it does. ` +
          `If another program uses port ${chroma.port}, put another port in CHROMA_URL in server/.env.`
      );
    }
  });
}

// Stripe first: asking the CLI for its secret blocks this process, which would stall Chroma's checks
const webhookSecret = stripeWebhookSecret();
await startChroma();

// The API. Only the webhook secret is set from here; every other setting still comes from server/.env.
const nodemon = path.join(serverDir, 'node_modules', 'nodemon', 'bin', 'nodemon.js');
const api = start(process.execPath, [nodemon, 'server.js'], {
  env: webhookSecret ? { ...process.env, STRIPE_WEBHOOK_SECRET: webhookSecret } : process.env,
});
api.on('exit', (code) => stopAll(code ?? 0));

if (webhookSecret) {
  info(`Forwarding Stripe webhooks to ${forwardTo}`);
  const listener = start(stripeCli, ['listen', '--forward-to', forwardTo, '--events', EVENTS], { env: stripeEnv });
  listener.on('exit', (code) => {
    if (!stopping) warn(`The Stripe CLI stopped (exit code ${code}). Card payments will stay Pending until you restart npm run dev.`);
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
