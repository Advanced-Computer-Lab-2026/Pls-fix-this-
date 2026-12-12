// One message of the conversation: the student's question, or the assistant's answer as Markdown
// (ChatMarkdown: tables, charts, diagrams and questions to click), the cards its tools attached
// (e.g. the Living plan, drawn from the server's data, not from the model's words, or a booking or
// message the assistant prepared, with the button that carries it out), and a pill for
// each page it pointed to (the server already checked the student may open them). The pill carries
// the page's menu icon and says where the page is in the menu; on hover it fills with the accent
// colour and shows only the icon and the page's name (chatbot.css).
import { Link } from 'react-router-dom';
import { Icon } from '../ui';
import { describeLink } from './chatLinks.js';
import { ChatMarkdown } from './ChatMarkdown.jsx';
import { LivingPlanCard } from './LivingPlanCard.jsx';
import { ActionCard } from './ActionCard.jsx';
import { SemesterLoadCard } from './SemesterLoadCard.jsx';

// The cards the widget can draw, by type; an unknown type is skipped. action: something the assistant
// prepared (a study-room booking, a message to the advisor) that the student confirms on the card
const CARD_VIEWS = { livingPlan: LivingPlanCard, action: ActionCard, semesterLoad: SemesterLoadCard };

// The page each kind of card is about: a message with that card always ends with a pill to the page
// (the server adds it too, chatbot.rules withToolPages; this covers answers saved before it did)
const CARD_PAGES = { livingPlan: { label: 'Living plan', to: '/my-graduation-plan/living-plan' } };

function linksOf(message, cards) {
  const links = [...(message.links ?? [])];
  cards.forEach((card) => {
    const page = CARD_PAGES[card.type];
    if (page && !links.some((link) => link.to === page.to)) links.push(page);
  });
  return links;
}

export function ChatMessage({ message, menu, onNavigate }) {
  const mine = message.role === 'user';
  const cards = (message.cards ?? []).filter((card) => CARD_VIEWS[card?.type]);
  const links = linksOf(message, cards);
  return (
    <li className={`chat-message ${mine ? 'is-mine' : 'is-assistant'}${cards.length ? ' has-cards' : ''}`} data-testid="chat-message">
      <span className="visually-hidden">{mine ? 'You said:' : 'Assistant:'}</span>
      {mine ? (
        <p className="chat-bubble">{message.content}</p>
      ) : (
        <div className="chat-bubble">
          <ChatMarkdown text={message.content} />
        </div>
      )}
      {cards.map((card, index) => {
        const View = CARD_VIEWS[card.type];
        // An action card's status is in its key: when a newer card replaces it, it is drawn again.
        // onNavigate is for the action cards' links (a Living plan card's page is the pill below)
        const key = `${card.type}-${card.variant ?? ''}-${card.actionId ?? index}-${card.status ?? ''}`;
        return <View key={key} card={card} fresh={Boolean(message.fresh)} onNavigate={onNavigate} />;
      })}
      {links.length > 0 && (
        <div className="chat-links">
          {links.map((link) => {
            const { trail, icon } = describeLink(link, menu);
            return (
              <Link
                key={link.to}
                to={link.to}
                className={`chat-link${trail ? ' has-trail' : ''}`}
                onClick={onNavigate}
                data-testid="chat-link"
              >
                <span className="chat-link-icon">
                  <Icon name={icon} size={16} />
                </span>
                <span className="chat-link-text">
                  <span className="chat-link-label">{link.label}</span>
                  {/* Where the page is in the menu; hidden on hover. A page outside the menu has none */}
                  {trail && <span className="chat-link-trail">{trail}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </li>
  );
}
