// The students' help assistant: a round button in the bottom-right corner of every student page that
// opens a chat panel. The assistant answers how-to questions and reads the student's own data; it
// never changes anything (it links to the page instead). Server side: /api/chatbot, see
// docs/CHATBOT_IMPLEMENTATION.md. Mounted by AppShell for students only.
// While an answer is on its way, a Thinking Orbs animation and a few words say what the assistant is
// doing (chatSteps.js); with the panel closed, the launcher shows the animation in a small badge.
// The launcher is the assistant's avatar; hovering it (or focusing it) while closed shows a small
// greeting bubble with the student's first name.
import { useEffect, useRef, useState } from 'react';
import { ThinkingOrb } from 'thinking-orbs';
import { Button, Icon, Spinner } from '../ui';
import { ChatMessage } from './ChatMessage.jsx';
import { useChat } from './useChat.js';
import { useShownStep } from './useShownStep.js';
import avatar from '../../assets/chatbot/assistant-avatar.webp';
import './chatbot.css';

// The server refuses longer questions (MAX_MESSAGE_LENGTH in chatbot.rules.js)
const MAX_LENGTH = 1000;

// First questions to try, by student type
const SUGGESTIONS = {
  advising: ["What's my next step?", 'What do I owe?', 'How do I change a tutorial?'],
  normal: ['What do I have tomorrow?', 'How do I swap groups?', 'When is the swap deadline?'],
};

// What the hover greeting says the assistant can help with, by student type
const GREETING_TOPICS = {
  advising: 'your payments, schedule and more',
  normal: 'your schedule, group swaps and more',
};

// "Lillian Adams" -> "Lillian"; no name -> ''
const firstName = (name) => (name ?? '').trim().split(/\s+/)[0] ?? '';

// On a phone the panel covers the page, so following a link closes it
const isNarrow = () => Boolean(window.matchMedia?.('(max-width: 600px)')?.matches);

export function ChatWidget({ studentType, userName }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const { messages, status, steps, error, load, send, newChat } = useChat();
  const launcherRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const sending = status === 'sending';
  // { orb, label } while waiting for an answer, else null
  const shown = useShownStep(steps, sending);
  const name = firstName(userName);

  useEffect(() => {
    if (!open) return;
    load();
    inputRef.current?.focus();
  }, [open, load]);

  // Keep the newest message in view
  useEffect(() => {
    if (open) endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [open, messages, sending]);

  const close = () => {
    setOpen(false);
    launcherRef.current?.focus();
  };

  async function submit(text = draft) {
    if (sending || !text.trim()) return;
    setDraft('');
    const sent = await send(text);
    if (!sent) setDraft(text);
    inputRef.current?.focus();
  }

  // Enter sends, Shift+Enter starts a new line
  function onInputKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <>
      {open && (
        <section
          className="chat-panel"
          role="dialog"
          aria-label="Advisely assistant"
          onKeyDown={(event) => event.key === 'Escape' && close()}
          data-testid="chat-panel"
        >
          <header className="chat-header">
            <img src={avatar} alt="" className="chat-avatar" />
            <div className="chat-header-text">
              <h2 className="text-title3">Assistant</h2>
              <p className="text-footnote text-secondary">
                Answers about Advisely and your studies. It can&rsquo;t make changes for you.
              </p>
            </div>
            <div className="chat-header-actions">
              {messages.length > 0 && (
                <Button size="sm" variant="plain" onClick={newChat} disabled={sending} data-testid="chat-new">
                  New chat
                </Button>
              )}
              <Button size="sm" variant="plain" icon="close" iconOnly label="Close the assistant" onClick={close} />
            </div>
          </header>

          <ol className="chat-messages" aria-live="polite" aria-busy={sending || status === 'loading'}>
            {status === 'loading' && (
              <li className="chat-status">
                <Spinner size={16} label="Loading" /> Loading your conversation…
              </li>
            )}
            {status !== 'loading' && messages.length === 0 && (
              <li className="chat-empty">
                <p>
                  Hi! Ask me how to do something on Advisely, or about your schedule, courses and{' '}
                  {studentType === 'advising' ? 'grades, requests and payments' : 'group swaps'}.
                </p>
                <div className="chat-suggestions">
                  {(SUGGESTIONS[studentType] ?? SUGGESTIONS.normal).map((question) => (
                    <Button key={question} size="sm" onClick={() => submit(question)} data-testid="chat-suggestion">
                      {question}
                    </Button>
                  ))}
                </div>
              </li>
            )}
            {messages.map((message, index) => (
              <ChatMessage key={index} message={message} onNavigate={() => isNarrow() && close()} />
            ))}
            {shown && (
              <li className="chat-message is-assistant" data-testid="chat-thinking">
                <p className="chat-bubble chat-thinking">
                  {/* The words beside it say the same, so screen readers skip the animation */}
                  <ThinkingOrb className="chat-orb" state={shown.orb} size={20} aria-hidden="true" />
                  {shown.label}
                </p>
              </li>
            )}
            <li ref={endRef} className="chat-end" aria-hidden="true" />
          </ol>

          {error && (
            <p className="chat-error" role="alert" data-testid="chat-error">
              <Icon name="alert" size={16} />
              {error}
            </p>
          )}

          <form
            className="chat-input"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <label htmlFor="chat-question" className="visually-hidden">
              Your question
            </label>
            <textarea
              id="chat-question"
              ref={inputRef}
              className="input chat-textarea"
              rows={2}
              value={draft}
              maxLength={MAX_LENGTH}
              placeholder="Ask a question…"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onInputKeyDown}
              data-testid="chat-input"
            />
            <Button
              type="submit"
              variant="primary"
              icon="send"
              iconOnly
              label="Send"
              loading={sending}
              disabled={!draft.trim()}
              data-testid="chat-send"
            />
          </form>
        </section>
      )}

      <button
        ref={launcherRef}
        type="button"
        className={`chat-launcher${open ? ' is-open' : ''}`}
        aria-expanded={open}
        aria-label={open ? 'Close the assistant' : shown ? 'Open the assistant (still answering)' : 'Ask the assistant'}
        aria-describedby={open ? undefined : 'chat-greeting'}
        onClick={() => (open ? close() : setOpen(true))}
        data-testid="chat-launcher"
      >
        {open ? (
          <Icon name="close" size={24} />
        ) : (
          <>
            <img src={avatar} alt="" className="chat-launcher-avatar" />
            {/* Closed while an answer is on its way: a badge shows the assistant still working. Light
                dots (theme "dark") on the accent colour, in both appearances. */}
            {shown && (
              <span className="chat-launcher-badge">
                <ThinkingOrb state={shown.orb} size={16} theme="dark" aria-hidden="true" />
              </span>
            )}
          </>
        )}
      </button>

      {/* The greeting shown while the closed launcher is hovered or focused (chatbot.css) */}
      {!open && (
        <div id="chat-greeting" className="chat-greeting" role="tooltip" data-testid="chat-greeting">
          <p className="chat-greeting-title">{name ? `Need a hand, ${name}?` : 'Need a hand?'}</p>
          <p className="chat-greeting-text">
            I&rsquo;m here to help with {GREETING_TOPICS[studentType] ?? GREETING_TOPICS.normal}.
          </p>
        </div>
      )}
    </>
  );
}
