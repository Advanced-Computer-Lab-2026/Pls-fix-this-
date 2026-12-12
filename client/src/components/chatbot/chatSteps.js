// What the widget shows while the assistant works: for each step the server streams (answerQuestion in
// chatbot.service.js), a Thinking Orbs animation and the words beside it. A tool gets its own animation
// and words, never "Thinking…". Plain JavaScript with no imports, so the server's tests can check that
// every tool activity (TOOL_ACTIVITY in chatbot.rules.js) has words here.

// orb: a ThinkingOrb state (thinking-orbs README); label: the words in the bubble
export const STEP_VIEWS = {
  searching: { orb: 'searching', label: 'Searching the help pages…' },
  thinking: { orb: 'solving', label: 'Thinking…' },
};

// While a tool runs, by the kind of data it reads
export const ACTIVITY_VIEWS = {
  schedule: { orb: 'working', label: 'Checking your schedule…' },
  terms: { orb: 'working', label: 'Checking the term dates…' },
  catalogue: { orb: 'connecting', label: 'Looking up courses…' },
  notifications: { orb: 'listening', label: 'Reading your notifications…' },
  swaps: { orb: 'shaping', label: 'Looking for swap options…' },
  requests: { orb: 'connecting', label: 'Checking your requests…' },
  payments: { orb: 'weaving', label: 'Checking your payments…' },
  record: { orb: 'weaving', label: 'Reading your academic record…' },
  plan: { orb: 'shaping', label: 'Working out your graduation path…' },
  rooms: { orb: 'searching', label: 'Checking the study rooms…' },
  message: { orb: 'weaving', label: 'Writing your message…' },
  calendar: { orb: 'connecting', label: 'Checking your Google Calendar…' },
  exams: { orb: 'searching', label: 'Checking your exams…' },
  information: { orb: 'working', label: 'Checking your information…' },
};

// The view for one streamed step ({ step, activity }). Before the first step arrives: "Thinking…"
export function stepView(step) {
  if (step?.step === 'tool') return ACTIVITY_VIEWS[step.activity] ?? ACTIVITY_VIEWS.information;
  return STEP_VIEWS[step?.step] ?? STEP_VIEWS.thinking;
}

// Two steps that look the same (e.g. the same kind of tool twice in a row) are shown once
export const sameStep = (a, b) => a?.step === b?.step && a?.activity === b?.activity;
