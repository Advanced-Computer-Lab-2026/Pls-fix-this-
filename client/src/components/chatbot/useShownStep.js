// Which of the assistant's steps the widget shows now. Steps can follow each other within milliseconds
// (a tool reads the database in about 100 ms), so each one stays on screen at least MIN_STEP_MS and
// the widget catches up one step at a time. A "Thinking…" that another step already follows is
// skipped, so catching up never shows it between two tools. Returns { orb, label } while waiting for
// an answer, else null: the answer replaces the bubble at once, without waiting out a step.
import { useEffect, useState } from 'react';
import { stepView } from './chatSteps.js';

export const MIN_STEP_MS = 800;

// Nothing shown yet. The server's first step is always the knowledge-base search, which is what the
// bubble says until that line arrives, so the bubble does not flick from "Thinking…" to it.
const START = { index: -1, since: 0 };
const FIRST_STEP = { step: 'searching' };

// The step to show after index
function nextIndex(steps, index) {
  let next = index + 1;
  while (next < steps.length - 1 && steps[next].step === 'thinking') next += 1;
  return next;
}

export function useShownStep(steps, waiting) {
  // index: the step on screen (in steps); since: when it appeared
  const [shown, setShown] = useState(START);

  // Each question starts from its first step
  useEffect(() => {
    if (!waiting) setShown(START);
  }, [waiting]);

  // Move on once the step on screen has been seen long enough
  useEffect(() => {
    if (!waiting || shown.index >= steps.length - 1) return undefined;
    const wait = shown.index < 0 ? 0 : Math.max(0, shown.since + MIN_STEP_MS - Date.now());
    const timer = setTimeout(() => setShown({ index: nextIndex(steps, shown.index), since: Date.now() }), wait);
    return () => clearTimeout(timer);
  }, [waiting, steps, shown]);

  if (!waiting) return null;
  return stepView(steps[Math.max(shown.index, 0)] ?? FIRST_STEP);
}
