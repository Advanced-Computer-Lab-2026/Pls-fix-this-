// What an answer's clickable parts can do in the chat: ask(question) sends a question as the
// student's next message (an ask link, a table row, a chart bar, a diagram node, a Living plan
// card's "Ask why"); busy is true while an answer is on its way, so they wait; onNavigate runs when
// a link inside an answer is followed (on a phone it closes the panel); onActionDone({ card, message })
// keeps a booking or message card's new state in the chat once it was confirmed or discarded, and adds
// the line the server wrote ("Done: …"). Given by ChatWidget.
import { createContext, useContext } from 'react';

export const ChatActionsContext = createContext({ ask: null, busy: false, onNavigate: undefined, onActionDone: undefined });

export const useChatActions = () => useContext(ChatActionsContext);
