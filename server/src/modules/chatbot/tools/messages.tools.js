// Tool: a message to the advising student's advisor (conversations module, the Messages page). The
// model writes the message; the tool checks the student can message their advisor and shows the
// draft on a card under the answer: the assistant never sends. The student edits it there if they
// like, and only their click on Send sends it (POST /chatbot/actions/:actionId/confirm).
import { messageSchema } from '../../conversations/conversations.validation.js';
import { MAX_MESSAGE_LENGTH } from '../../conversations/conversations.rules.js';
import { actionCard, proposalForModel } from '../chatbot.rules.js';
import { proposeAction } from '../actions/index.js';
import { checked, withCard } from './common.js';

export const messagesTools = [
  {
    name: 'draft_advisor_message',
    description:
      `Prepares a message from the student to their advisor and shows it as a draft on a card under your answer, with the advisor's name and a Send button; it sends nothing. Write the whole message in body, as the advisor will read it. Use it when the student asks you to message, tell, ask or email their advisor something, and again with a new body when they ask for changes ("shorter", "more formal").`,
    schema: {
      type: 'object',
      properties: {
        body: {
          type: 'string',
          description: `The message: a greeting with the advisor's name, the student's point in a few clear, polite sentences with only facts the student gave, and a sign-off with the student's first name. At most ${MAX_MESSAGE_LENGTH} characters.`,
        },
      },
      required: ['body'],
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(messageSchema, { body: input.body });
      if (error) return { error };
      const action = await proposeAction(ctx, 'advisorMessage', value);
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
];
