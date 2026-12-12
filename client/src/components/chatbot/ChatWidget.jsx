// The students' help assistant: a round button in the bottom-right corner of every student page that
// opens a side panel on the right, over the page. The assistant answers how-to questions and reads
// the student's own data; it never changes anything itself (it links to the page instead; a Live
// plan card lets the student save their own path). Its answers can be clicked: questions to ask next,
// table rows, chart bars, diagram nodes (ChatActionsContext). Server side: /api/chatbot, see
// docs/CHATBOT_IMPLEMENTATION.md. Mounted by AppShell for students only.
// While an answer is on its way, a Thinking Orbs animation and a few words say what the assistant is
// doing (chatSteps.js); with the panel closed, the launcher shows the animation in a small badge.
// The launcher is the assistant's avatar; hovering it (or focusing it) while closed shows a small
// greeting bubble with the student's first name.
// The panel closes with its close button, Escape, the launcher, or a press anywhere outside it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ThinkingOrb } from 'thinking-orbs';
import { Button, Icon, Spinner } from '../ui';
import { ChatMessage } from './ChatMessage.jsx';
import { ChatActionsContext } from './ChatActionsContext.js';
import { useChat } from './useChat.js';
import { useShownStep } from './useShownStep.js';
import { firstName } from '../../pages/home/homeRules.js';
import { menuFor } from '../../session/menu.js';
import avatar from '../../assets/chatbot/assistant-avatar.webp';
import './chatbot.css';

// The server refuses longer questions (MAX_MESSAGE_LENGTH in chatbot.rules.js)
const MAX_LENGTH = 1000;

// First questions to try, by student type: four cards, two to a row
const SUGGESTIONS = {
  advising: [
    { question: "What's my next step?", icon: 'sparkle' },
    { question: 'What do I owe?', icon: 'wallet' },
    { question: 'How do I change a tutorial?', icon: 'swap' },
    { question: 'I failed a course. Will I still graduate on time?', icon: 'graduation' },
  ],
  normal: [
    { question: 'What do I have tomorrow?', icon: 'sparkle' },
    { question: 'How do I swap groups?', icon: 'swap' },
    { question: 'When is the swap deadline?', icon: 'clock' },
    { question: 'When does teaching end?', icon: 'terms' },
  ],
};

// What the hover greeting says the assistant can help with, by student type
const GREETING_TOPICS = {
  advising: 'your payments, schedule and more',
  normal: 'your schedule, group swaps and more',
};

// On a phone the panel covers the page, so following a link closes it
const isNarrow = () => Boolean(window.matchMedia?.('(max-width: 600px)')?.matches);

export function ChatWidget({ studentType, userName }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const { messages, status, steps, error, load, send, newChat, applyAction } = useChat();
  const launcherRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const sending = status === 'sending';
  // { orb, label } while waiting for an answer, else null
  const shown = useShownStep(steps, sending);
  // The student's first name, or null when the session has none
  const name = userName?.trim() ? firstName(userName) : null;
  // The student's menu: page links say where they lead in it
  const menu = useMemo(() => menuFor('student', studentType), [studentType]);

  useEffect(() => {
    if (!open) return;
    load();
    inputRef.current?.focus();
  }, [open, load]);

  // Keep the newest message in view
  useEffect(() => {
    if (open) endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [open, messages, sending]);

  // The launcher is hidden while the panel is open: focus goes back to it once it shows again, except
  // after a press outside the panel (focus stays where the student pressed)
  const wasOpen = useRef(false);
  const focusLauncher = useRef(true);
  useEffect(() => {
    if (wasOpen.current && !open && focusLauncher.current) launcherRef.current?.focus();
    focusLauncher.current = true;
    wasOpen.current = open;
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  // A press anywhere outside the open panel closes it. A press inside counts even when it lands in
  // something the panel opened elsewhere in the page: React events bubble through portals, so the
  // panel marks its own presses (onPointerDownCapture) before the page's listener below runs. The
  // launcher toggles the panel itself, and toasts are left alone.
  const pressedInside = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      const inside = pressedInside.current;
      pressedInside.current = false;
      if (inside || launcherRef.current?.contains(event.target) || event.target.closest?.('.toasts')) return;
      focusLauncher.current = false;
      close();
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, close]);

  async function submit(text = draft) {
    if (sending || !text.trim()) return;
    setDraft('');
    const sent = await send(text);
    if (!sent) setDraft(text);
    inputRef.current?.focus();
  }

  // What an answer's clickable parts use (ChatActionsContext): one ask for the widget's whole life,
  // so a diagram is not drawn again on every render
  const submitRef = useRef(submit);
  submitRef.current = submit;
  const ask = useCallback((question) => submitRef.current(question), []);
  const onNavigate = useCallback(() => isNarrow() && close(), [close]);
  const actions = useMemo(
    () => ({ ask, busy: sending, onNavigate, onActionDone: applyAction }),
    [ask, sending, onNavigate, applyAction]
  );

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
        <ChatActionsContext.Provider value={actions}>
          <section
            className="chat-panel"
            role="dialog"
            aria-label="VOTA, Voice of the Advisely"
            onKeyDown={(event) => event.key === 'Escape' && close()}
            onPointerDownCapture={() => {
              pressedInside.current = true;
            }}
            data-testid="chat-panel"
          >
            <header className="chat-header">
              <div className="chat-identity">
                <span className="chat-identity-avatar">
                  <img src={avatar} alt="" />
                  <span className="chat-online" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="chat-identity-name">VOTA</h2>
                  <p className="chat-identity-role">Voice of the Advisely</p>
                </div>
              </div>
              <div className="chat-header-actions">
                <button
                  type="button"
                  className="chat-new"
                  onClick={newChat}
                  disabled={sending}
                  data-testid="chat-new"
                >
                  Start a new chat
                  <Icon name="newChat" size={16} />
                </button>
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
                  <div className="chat-welcome" data-testid="chat-welcome">
                    <p className="chat-welcome-title">Hi {name ?? 'there'} 👋</p>
                    <p className="chat-welcome-text">
                      I&rsquo;m VOTA. Ask me about Advisely, your schedule or{' '}
                      {studentType === 'advising' ? 'your payments' : 'group swaps'}.
                    </p>
                  </div>
                  <h3 className="chat-suggestions-label" id="chat-try-asking">
                    Try asking
                  </h3>
                  <div className="chat-suggestions" role="group" aria-labelledby="chat-try-asking">
                    {(SUGGESTIONS[studentType] ?? SUGGESTIONS.normal).map(({ question, icon }) => (
                      <button
                        key={question}
                        type="button"
                        className="chat-suggestion"
                        onClick={() => submit(question)}
                        data-testid="chat-suggestion"
                      >
                        <span className="chat-suggestion-icon">
                          <Icon name={icon} size={18} />
                        </span>
                        {question}
                      </button>
                    ))}
                  </div>
                </li>
              )}
              {messages.map((message, index) => (
                <ChatMessage key={index} message={message} menu={menu} onNavigate={onNavigate} />
              ))}
              {shown && (
                <li className="chat-message is-assistant" data-testid="chat-thinking">
                  <p className="chat-bubble chat-thinking">
                    {/* The words beside it say the same, so screen readers skip the animation */}
                    <ThinkingOrb className="chat-orb" state={shown.orb} size={20} aria-hidden="true" />
                    <span className="chat-thinking-label">{shown.label}</span>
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
              <div className="chat-composer">
                <textarea
                  id="chat-question"
                  ref={inputRef}
                  className="chat-textarea"
                  rows={1}
                  value={draft}
                  maxLength={MAX_LENGTH}
                  placeholder="How can I help you today?"
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onInputKeyDown}
                  data-testid="chat-input"
                />
                {/* Grey until there is something to send, then the accent colour */}
                <button
                  type="submit"
                  className={`chat-send${draft.trim() ? ' is-ready' : ''}`}
                  aria-label="Send"
                  disabled={sending || !draft.trim()}
                  data-testid="chat-send"
                >
                  {sending ? <Spinner size={16} label="Working" /> : <Icon name="arrowUp" size={18} />}
                </button>
              </div>
              <p className="chat-note">VOTA never changes anything by itself — it needs your confirmation before any action.</p>
            </form>
          </section>
        </ChatActionsContext.Provider>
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
                <ThinkingOrb state={shown.orb} size={20} theme="dark" aria-hidden="true" />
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
