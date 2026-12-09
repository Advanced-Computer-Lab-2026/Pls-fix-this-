// One message of the conversation: the student's question, or the assistant's answer with
// a pill for each page it pointed to (the server already checked the student may open them). The
// pill carries the page's menu icon and says where the page is in the menu; on hover it fills with
// the accent colour and shows only the icon and the page's name (chatbot.css).
import { Link } from 'react-router-dom';
import { Icon } from '../ui';
import { describeLink } from './chatLinks.js';

// The assistant is told to write plain text; any stray **bold** or *italic* marks are removed
const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|\s)\*(\S[^*]*\S|\S)\*(?=\s|$)/g, '$1$2');

export function ChatMessage({ message, menu, onNavigate }) {
  const mine = message.role === 'user';
  return (
    <li className={`chat-message ${mine ? 'is-mine' : 'is-assistant'}`} data-testid="chat-message">
      <span className="visually-hidden">{mine ? 'You said:' : 'Assistant:'}</span>
      <p className="chat-bubble">{mine ? message.content : plain(message.content)}</p>
      {message.links?.length > 0 && (
        <div className="chat-links">
          {message.links.map((link) => {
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
