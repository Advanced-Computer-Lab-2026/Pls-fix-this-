// `npm run dev`: the API under nodemon, plus the Stripe CLI forwarding Stripe's webhooks to it, so
// card payments work locally without `stripe login` or copying a webhook secret by hand.
//
// 1. Reads STRIPE_SECRET_KEY and PORT from server/.env (the shell's own values win).
// 2. Asks the Stripe CLI for its webhook signing secret (`stripe listen --print-secret`).
// 3. Starts the API with that secret as STRIPE_WEBHOOK_SECRET, and `stripe listen --forward-to` it.
//
// Without the Stripe CLI or a test key, it warns and starts the API alone (card payments then stay
// Pending, everything else works). `npm run dev:api` always starts the API alone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';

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

const webhookSecret = stripeWebhookSecret();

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
