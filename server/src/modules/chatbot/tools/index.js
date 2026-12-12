// The student's tools: functions over the services students already use, built for one signed-in
// student, filtered by student type (TOOL_AUDIENCE in chatbot.rules.js), and wrapped as LangChain
// tools. The wrapping is the only LangChain part; the tools themselves are plain objects. They read,
// except those that prepare an action (propose_room_booking, draft_advisor_message,
// propose_calendar_event, propose_exams_to_calendar, propose_exam_clash_choice,
// propose_exam_clash_withdraw): those save a proposal the student confirms on a card (actions/), and change nothing else.
import { AppError } from '../../../core/errors/AppError.js';
import { loadPackage } from '../../../config/chatbot.js';
import { toolActivity, toolNamesFor, toolResultText } from '../chatbot.rules.js';
import { termsTools } from './terms.tools.js';
import { scheduleTools } from './schedule.tools.js';
import { catalogueTools } from './catalogue.tools.js';
import { swapsTools } from './swaps.tools.js';
import { requestsTools } from './requests.tools.js';
import { financesTools } from './finances.tools.js';
import { academicTools } from './academic.tools.js';
import { accountTools } from './account.tools.js';
import { livingPlanTools } from './livingPlan.tools.js';
import { roomsTools } from './rooms.tools.js';
import { messagesTools } from './messages.tools.js';
import { calendarTools } from './calendar.tools.js';
import { plannerTools } from './planner.tools.js';
import { examsTools } from './exams.tools.js';
import { CARD } from './common.js';

export const ALL_TOOLS = [
  ...termsTools,
  ...scheduleTools,
  ...catalogueTools,
  ...swapsTools,
  ...requestsTools,
  ...financesTools,
  ...academicTools,
  ...accountTools,
  ...livingPlanTools,
  ...roomsTools,
  ...messagesTools,
  ...calendarTools,
  ...plannerTools,
  ...examsTools,
];

// The tool definitions this student type gets
export function toolsFor(studentType) {
  const names = toolNamesFor(studentType);
  return ALL_TOOLS.filter((definition) => names.includes(definition.name));
}

// The same definitions, reporting through onStep while they run, for the widget's progress:
// { step: 'tool', activity } when a tool starts, and { step: 'thinking' } when no tool is running any
// more (the model has the results). The model may run several tools at once, hence the count.
export function withProgress(definitions, onStep) {
  let running = 0;
  return definitions.map((definition) => ({
    ...definition,
    run: async (ctx, input) => {
      running += 1;
      onStep({ step: 'tool', activity: toolActivity(definition.name) });
      try {
        return await definition.run(ctx, input);
      } finally {
        running -= 1;
        if (running === 0) onStep({ step: 'thinking' });
      }
    },
  }));
}

// The same definitions, putting the card a tool attached to its result (common.js withCard) into
// cards, for the widget to draw under the answer. The model's copy of the result never has it.
export function withCards(definitions, cards) {
  return definitions.map((definition) => ({
    ...definition,
    run: async (ctx, input) => {
      const result = await definition.run(ctx, input);
      if (result?.[CARD]) cards.push(result[CARD]);
      return result;
    },
  }));
}

// Runs one tool for this student and returns what the model reads: the result as JSON text, or
// { error } when the service refused (the assistant then explains it, e.g. "your schedule isn't
// ready yet"). An unexpected error is logged and hidden from the model.
export async function runTool(definition, ctx, input) {
  try {
    const result = await definition.run(ctx, input ?? {});
    return toolResultText(result, { maxItems: definition.maxItems });
  } catch (err) {
    if (err instanceof AppError) return JSON.stringify({ error: err.message });
    console.error(`[chatbot] The ${definition.name} tool failed:`, err);
    return JSON.stringify({ error: 'This information could not be loaded right now.' });
  }
}

// The definitions as LangChain tools bound to one student: ctx = { user (req.user), profile
// (users.service getProfile), chatId (the chat the answer goes to, for proposals) }. Called by agent/agent.js only, so nothing else needs LangChain.
export async function toLangChainTools(definitions, ctx) {
  const { tool } = await loadPackage('@langchain/core/tools');
  return definitions.map((definition) =>
    tool((input) => runTool(definition, ctx, input), {
      name: definition.name,
      description: definition.description,
      schema: definition.schema,
    })
  );
}
