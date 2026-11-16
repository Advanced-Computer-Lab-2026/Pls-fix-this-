// Scheduled jobs runner (Shared Contracts: one setup for Team 2's reminders, req 121, and probation
// emails, req 118; swap expiry can reuse it). A job is a name, how often it runs, and an async function.
// Jobs run once shortly after the server starts, then every `everyMs`. A run never overlaps the
// previous one, and a failing run is logged without stopping the job.
//
// Started by server.js only, so tests and seed scripts never run jobs. SCHEDULED_JOBS=off turns them off.

const timers = new Map();

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

async function runOnce(job, state) {
  if (state.running) return; // the previous run is still going
  state.running = true;
  try {
    await job.run();
  } catch (err) {
    console.error(`Scheduled job "${job.name}" failed: ${err.message}`);
  } finally {
    state.running = false;
  }
}

// jobs: [{ name, everyMs, run, firstRunAfterMs? }]
export function startScheduledJobs(jobs) {
  if (process.env.SCHEDULED_JOBS === 'off') {
    console.log('Scheduled jobs are off (SCHEDULED_JOBS=off)');
    return;
  }
  for (const job of jobs) {
    if (timers.has(job.name)) continue;
    const state = { running: false };
    const first = setTimeout(() => runOnce(job, state), job.firstRunAfterMs ?? 10_000);
    const repeat = setInterval(() => runOnce(job, state), job.everyMs);
    // The timers must not keep the process alive on their own
    first.unref();
    repeat.unref();
    timers.set(job.name, [first, repeat]);
    console.log(`Scheduled job "${job.name}" runs every ${Math.round(job.everyMs / HOUR)} h`);
  }
}

export function stopScheduledJobs() {
  for (const [first, repeat] of timers.values()) {
    clearTimeout(first);
    clearInterval(repeat);
  }
  timers.clear();
}
