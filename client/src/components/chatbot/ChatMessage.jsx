// One message of the conversation: the student's question, or the assistant's answer with buttons to
// the pages it pointed to (the server already checked the student may open them).
import { Button } from '../ui';

// The assistant is told to write plain text; any stray **bold** or *italic* marks are removed
const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|\s)\*(\S[^*]*\S|\S)\*(?=\s|$)/g, '$1$2');

export function ChatMessage({ message, onNavigate }) {
  const mine = message.role === 'user';
  return (
    <li className={`chat-message ${mine ? 'is-mine' : 'is-assistant'}`} data-testid="chat-message">
      <span className="visually-hidden">{mine ? 'You said:' : 'Assistant:'}</span>
      <p className="chat-bubble">{mine ? message.content : plain(message.content)}</p>
      {message.links?.length > 0 && (
        <div className="chat-links">
          {message.links.map((link) => (
            <Button key={link.to} to={link.to} size="sm" variant="plain" icon="chevron-right" onClick={onNavigate} data-testid="chat-link">
              {link.label}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
