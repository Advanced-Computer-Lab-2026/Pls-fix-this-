import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChatWidget } from './ChatWidget.jsx';
import { CHAT_ID_KEY } from './useChat.js';
import { api } from '../../lib/api.js';

// The widget only talks to /api/chatbot through lib/api.js
vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(), stream: vi.fn(), del: vi.fn() },
}));

// jsdom has no canvas: the orb is replaced by a tag that shows which animation was asked for
vi.mock('thinking-orbs', async () => {
  const { createElement } = await import('react');
  return {
    ThinkingOrb: ({ state, theme, size }) =>
      createElement('span', { 'data-testid': 'thinking-orb', 'data-state': state, 'data-theme': theme, 'data-size': size }),
  };
});

afterEach(cleanup);

// A chat id as the server makes them
const CHAT_A = 'a'.repeat(24);
const CHAT_B = 'b'.repeat(24);
// The widget asks on the streamed route (its steps go to the callback, see the tests at the end)
const MESSAGES = '/chatbot/messages/stream';

// An answer the test sends line by line: step({ step, activity }), then finish(result)
function controlledStream() {
  const control = {};
  api.stream.mockImplementation(
    (path, body, onEvent) =>
      new Promise((resolve) => {
        control.step = (event) => act(() => onEvent({ type: 'step', ...event }));
        control.finish = (result) => act(async () => resolve(result));
      })
  );
  return control;
}

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
  api.get.mockResolvedValue({ messages: [] });
  api.del.mockResolvedValue(null);
});

function renderWidget({ studentType = 'advising', path = '/payment-requests', userName } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ChatWidget studentType={studentType} userName={userName} />
    </MemoryRouter>
  );
}

const open = () => fireEvent.click(screen.getByTestId('chat-launcher'));
const type = (text) => fireEvent.change(screen.getByTestId('chat-input'), { target: { value: text } });
const ask = async (text, reply) => {
  type(text);
  fireEvent.click(screen.getByTestId('chat-send'));
  expect(await screen.findByText(reply)).toBeTruthy();
};

describe('ChatWidget', () => {
  it('greets the student by first name in the launcher bubble, which goes away once the panel is open', () => {
    renderWidget({ userName: 'Lillian Adams' });
    const greeting = screen.getByTestId('chat-greeting');
    expect(greeting.textContent).toContain('Need a hand, Lillian?');
    expect(greeting.textContent).toContain('payments, schedule and more');
    expect(screen.getByTestId('chat-launcher').getAttribute('aria-describedby')).toBe('chat-greeting');
    open();
    expect(screen.queryByTestId('chat-greeting')).toBeNull();
  });

  it('greets without a name when the session has none', () => {
    renderWidget({ studentType: 'normal' });
    const greeting = screen.getByTestId('chat-greeting');
    expect(greeting.textContent).toContain('Need a hand?');
    expect(greeting.textContent).toContain('group swaps');
  });

  it('keeps the send button grey and disabled until something is typed', () => {
    renderWidget();
    open();
    const sendButton = screen.getByTestId('chat-send');
    expect(sendButton.disabled).toBe(true);
    expect(sendButton.classList.contains('is-ready')).toBe(false);
    type('h');
    expect(sendButton.disabled).toBe(false);
    expect(sendButton.classList.contains('is-ready')).toBe(true);
  });

  it('shows "Start a new chat" in the header, clickable even before the first question', () => {
    renderWidget();
    open();
    const newChat = screen.getByTestId('chat-new');
    expect(newChat.textContent).toBe('Start a new chat');
    expect(newChat.disabled).toBe(false);
  });

  it('opens from the launcher and, in a tab with no chat yet, loads nothing and suggests questions for the student type', async () => {
    renderWidget({ studentType: 'normal' });
    expect(screen.queryByTestId('chat-panel')).toBeNull();
    open();
    expect(screen.getByTestId('chat-panel')).toBeTruthy();
    const suggestions = await screen.findAllByTestId('chat-suggestion');
    expect(suggestions.map((button) => button.textContent)).toContain('How do I swap groups?');
    expect(api.get).not.toHaveBeenCalled();
  });

  it('sends the question with the page it was asked from and shows the answer with its page links', async () => {
    api.stream.mockResolvedValue({
      reply: 'Open Payment requests and press Pay now.',
      links: [{ label: 'Payment requests', to: '/payment-requests' }],
      chatId: CHAT_A,
    });
    renderWidget();
    open();
    type('How do I pay?');
    fireEvent.keyDown(screen.getByTestId('chat-input'), { key: 'Enter' });

    expect(await screen.findByText('Open Payment requests and press Pay now.')).toBeTruthy();
    expect(api.stream).toHaveBeenCalledWith(MESSAGES, { message: 'How do I pay?', pagePath: '/payment-requests' }, expect.any(Function));
    expect(screen.getByText('How do I pay?')).toBeTruthy();
    expect(screen.getByTestId('chat-link').getAttribute('href')).toBe('/payment-requests');
    // The pill says where the page is in the student's menu
    expect(screen.getByTestId('chat-link').textContent).toContain('Finances › Payment requests');
    expect(screen.getByTestId('chat-input').value).toBe('');
  });

  it('shows why a question failed and gives the text back to send again', async () => {
    api.stream.mockRejectedValue(new Error('You are sending messages too quickly. Please wait a minute and try again.'));
    renderWidget();
    open();
    type('What do I owe?');
    fireEvent.click(screen.getByTestId('chat-send'));

    expect((await screen.findByTestId('chat-error')).textContent).toMatch(/too quickly/);
    expect(screen.getByTestId('chat-input').value).toBe('What do I owe?');
    expect(screen.queryAllByTestId('chat-message')).toHaveLength(0);
  });

  it("keeps the tab's chat: the next question carries the chat id the first answer gave", async () => {
    api.stream
      .mockResolvedValueOnce({ reply: 'First answer', links: [], chatId: CHAT_A })
      .mockResolvedValueOnce({ reply: 'Second answer', links: [], chatId: CHAT_A });
    renderWidget();
    open();
    await ask('First question', 'First answer');
    await ask('Second question', 'Second answer');

    expect(api.stream).toHaveBeenNthCalledWith(1, MESSAGES, { message: 'First question', pagePath: '/payment-requests' }, expect.any(Function));
    expect(api.stream).toHaveBeenNthCalledWith(
      2,
      MESSAGES,
      { message: 'Second question', pagePath: '/payment-requests', chatId: CHAT_A },
      expect.any(Function)
    );
    expect(window.sessionStorage.getItem(CHAT_ID_KEY)).toBe(CHAT_A);
  });

  it("restores this tab's chat after a reload, and New chat starts a new one", async () => {
    window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
    api.get.mockResolvedValue({
      messages: [
        { role: 'user', content: 'Hi', links: [] },
        { role: 'assistant', content: 'Hello! How can I help?', links: [] },
      ],
    });
    api.stream.mockResolvedValue({ reply: 'Fresh answer', links: [], chatId: CHAT_B });
    renderWidget();
    open();
    expect(await screen.findByText('Hello! How can I help?')).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(`/chatbot/chats/${CHAT_A}`);

    fireEvent.click(screen.getByTestId('chat-new'));
    await waitFor(() => expect(screen.queryAllByTestId('chat-message')).toHaveLength(0));
    expect(api.del).toHaveBeenCalledWith(`/chatbot/chats/${CHAT_A}`);
    expect(window.sessionStorage.getItem(CHAT_ID_KEY)).toBeNull();

    // The next question starts a new chat: no chat id is sent
    await ask('New question', 'Fresh answer');
    expect(api.stream).toHaveBeenCalledWith(MESSAGES, { message: 'New question', pagePath: '/payment-requests' }, expect.any(Function));
    expect(window.sessionStorage.getItem(CHAT_ID_KEY)).toBe(CHAT_B);
  });

  it('starts empty, without an error, when the saved chat is gone', async () => {
    window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
    api.get.mockRejectedValue(Object.assign(new Error('Chat not found'), { status: 404 }));
    renderWidget();
    open();
    expect(await screen.findAllByTestId('chat-suggestion')).not.toHaveLength(0);
    expect(screen.queryByTestId('chat-error')).toBeNull();
    expect(window.sessionStorage.getItem(CHAT_ID_KEY)).toBeNull();
  });

  it('writes answers as Markdown: bold stays bold, never as stars', async () => {
    window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
    api.get.mockResolvedValue({ messages: [{ role: 'assistant', content: 'Press **Pay now** on the bill.', links: [] }] });
    renderWidget();
    open();
    const bold = await screen.findByText('Pay now');
    expect(bold.tagName).toBe('STRONG');
    expect(screen.getByTestId('chat-panel').textContent).not.toContain('**');
  });

  it('closes with Escape, and focus goes back to the launcher', async () => {
    renderWidget();
    open();
    // The launcher hides while the side panel is open
    expect(screen.getByTestId('chat-launcher').className).toContain('is-open');
    fireEvent.keyDown(screen.getByTestId('chat-panel'), { key: 'Escape' });
    expect(screen.queryByTestId('chat-panel')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('chat-launcher'));
  });

  it('closes on a press outside the panel, and focus stays where the student pressed', () => {
    const outside = document.createElement('button');
    outside.textContent = 'A page button';
    document.body.appendChild(outside);
    try {
      renderWidget();
      open();
      fireEvent.pointerDown(screen.getByTestId('chat-panel'));
      fireEvent.pointerDown(screen.getByTestId('chat-input'));
      fireEvent.pointerDown(screen.getByText('VOTA'));
      expect(screen.getByTestId('chat-panel')).toBeTruthy();

      outside.focus();
      fireEvent.pointerDown(outside);
      expect(screen.queryByTestId('chat-panel')).toBeNull();
      expect(document.activeElement).toBe(outside);
    } finally {
      outside.remove();
    }
  });

  it('stays open on a press on a toast, and the launcher still closes it once (not open again)', () => {
    const toasts = document.createElement('div');
    toasts.className = 'toasts';
    const toast = document.createElement('button');
    toasts.appendChild(toast);
    document.body.appendChild(toasts);
    try {
      renderWidget();
      open();
      fireEvent.pointerDown(toast);
      expect(screen.getByTestId('chat-panel')).toBeTruthy();

      const launcher = screen.getByTestId('chat-launcher');
      fireEvent.pointerDown(launcher);
      fireEvent.click(launcher);
      expect(screen.queryByTestId('chat-panel')).toBeNull();
    } finally {
      toasts.remove();
    }
  });

  it('shows VOTA, "Voice of the Advisely" and that every action needs the student\'s confirmation', () => {
    renderWidget();
    open();
    const panel = screen.getByRole('dialog', { name: 'VOTA, Voice of the Advisely' });
    expect(panel).toBe(screen.getByTestId('chat-panel'));
    expect(panel.querySelector('.chat-identity-name').textContent).toBe('VOTA');
    expect(panel.querySelector('.chat-identity-role').textContent).toBe('Voice of the Advisely');
    expect(panel.querySelector('.chat-note').textContent).toBe('VOTA never changes anything by itself — it needs your confirmation before any action.');
  });

  it('says what the assistant is doing while it answers, a tool in its own words and animation', async () => {
    const stream = controlledStream();
    renderWidget({ studentType: 'normal' });
    open();
    type('What do I have tomorrow?');
    fireEvent.click(screen.getByTestId('chat-send'));

    // The server's first step is the search, so the bubble says it from the start
    expect((await screen.findByTestId('chat-thinking')).textContent).toBe('Searching the help pages…');
    expect(screen.getByTestId('thinking-orb').dataset.state).toBe('searching');

    // The tool comes within milliseconds; each step stays a moment, so it still shows. The
    // "thinking" between the search and the tool is skipped.
    stream.step({ step: 'searching' });
    stream.step({ step: 'thinking' });
    stream.step({ step: 'tool', activity: 'schedule' });
    expect(await screen.findByText('Checking your schedule…', {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByTestId('thinking-orb').dataset.state).toBe('working');

    stream.step({ step: 'thinking' });
    expect(await screen.findByText('Thinking…', {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.getByTestId('thinking-orb').dataset.state).toBe('solving');

    // The answer replaces the bubble at once
    await stream.finish({ reply: 'You have Databases at 8:15.', links: [], chatId: CHAT_A });
    expect(screen.getByText('You have Databases at 8:15.')).toBeTruthy();
    expect(screen.queryByTestId('chat-thinking')).toBeNull();
    expect(screen.queryByTestId('thinking-orb')).toBeNull();
  });

  it('shows the animation on the launcher when the panel is closed before the answer comes', async () => {
    const stream = controlledStream();
    renderWidget();
    open();
    type('What do I owe?');
    fireEvent.click(screen.getByTestId('chat-send'));
    await screen.findByTestId('chat-thinking');

    fireEvent.click(screen.getByTestId('chat-launcher'));
    const launcher = screen.getByTestId('chat-launcher');
    expect(launcher.getAttribute('aria-label')).toBe('Open the assistant (still answering)');
    const orb = launcher.querySelector('[data-testid="thinking-orb"]');
    // thinking-orbs only draws at 20, 32 or 64px; any other size crashes the page
    expect(['20', '32', '64']).toContain(orb.getAttribute('data-size'));
    expect(orb.dataset.state).toBe('searching');
    // Light dots on the accent colour
    expect(orb.dataset.theme).toBe('dark');

    await stream.finish({ reply: 'Nothing is due.', links: [], chatId: CHAT_A });
    expect(launcher.querySelector('[data-testid="thinking-orb"]')).toBeNull();
    expect(launcher.getAttribute('aria-label')).toBe('Ask the assistant');
    open();
    expect(await screen.findByText('Nothing is due.')).toBeTruthy();
  });
});
