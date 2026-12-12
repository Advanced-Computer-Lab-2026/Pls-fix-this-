// Action: a message from the student to their advisor, through the conversations module's service
// (the advisor chat of the Messages page). prepare checks the student may message their advisor,
// without opening the conversation; execute opens it (or finds it) and sends the message, and the
// advisor gets the usual "new message" email.
import { checkAdvisorChat, openConversation, sendMessage } from '../../conversations/conversations.service.js';

export const advisorMessageAction = {
  kind: 'advisorMessage',

  // input: { body }, already checked with conversations' messageSchema -> { input, details }
  async prepare(user, { body }) {
    const { advisor } = await checkAdvisorChat(user);
    return { input: { body }, details: { to: advisor.fullName, body } };
  },

  // The student may have changed the text on the card before pressing Send
  withEdits: ({ input, details }, { body } = {}) =>
    body ? { input: { ...input, body }, details: { ...details, body } } : { input, details },

  async execute(user, { body }) {
    const conversation = await openConversation(user, {});
    const message = await sendMessage(user, conversation.id, body);
    return { result: { conversationId: String(conversation.id), sentAt: message.createdAt } };
  },
};
