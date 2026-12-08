import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChatWidget } from './ChatWidget.jsx';
import { CHAT_ID_KEY } from './useChat.js';
import { api } from '../../lib/api.js';

// The widget only talks to /api/chatbot through lib/api.js
vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), del: vi.fn() },
}));

afterEach(cleanup);

// A chat id as the server makes them
const CHAT_A = 'a'.repeat(24);
const CHAT_B = 'b'.repeat(24);

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
  api.get.mockResolvedValue({ messages: [] });
  api.del.mockResolvedValue(null);
});

function renderWidget({ studentType = 'advising', path = '/payment-requests' } = {}) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ChatWidget studentType={studentType} />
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
    api.post.mockResolvedValue({
      reply: 'Open Payment requests and press Pay now.',
      links: [{ label: 'Payment requests', to: '/payment-requests' }],
      chatId: CHAT_A,
    });
    renderWidget();
    open();
    type('How do I pay?');
    fireEvent.keyDown(screen.getByTestId('chat-input'), { key: 'Enter' });

    expect(await screen.findByText('Open Payment requests and press Pay now.')).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith('/chatbot/messages', { message: 'How do I pay?', pagePath: '/payment-requests' });
    expect(screen.getByText('How do I pay?')).toBeTruthy();
    expect(screen.getByTestId('chat-link').getAttribute('href')).toBe('/payment-requests');
    expect(screen.getByTestId('chat-input').value).toBe('');
  });

  it('shows why a question failed and gives the text back to send again', async () => {
    api.post.mockRejectedValue(new Error('You are sending messages too quickly. Please wait a minute and try again.'));
    renderWidget();
    open();
    type('What do I owe?');
    fireEvent.click(screen.getByTestId('chat-send'));

    expect((await screen.findByTestId('chat-error')).textContent).toMatch(/too quickly/);
    expect(screen.getByTestId('chat-input').value).toBe('What do I owe?');
    expect(screen.queryAllByTestId('chat-message')).toHaveLength(0);
  });

  it("keeps the tab's chat: the next question carries the chat id the first answer gave", async () => {
    api.post
      .mockResolvedValueOnce({ reply: 'First answer', links: [], chatId: CHAT_A })
      .mockResolvedValueOnce({ reply: 'Second answer', links: [], chatId: CHAT_A });
    renderWidget();
    open();
    await ask('First question', 'First answer');
    await ask('Second question', 'Second answer');

    expect(api.post).toHaveBeenNthCalledWith(1, '/chatbot/messages', { message: 'First question', pagePath: '/payment-requests' });
    expect(api.post).toHaveBeenNthCalledWith(2, '/chatbot/messages', {
      message: 'Second question',
      pagePath: '/payment-requests',
      chatId: CHAT_A,
    });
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
    api.post.mockResolvedValue({ reply: 'Fresh answer', links: [], chatId: CHAT_B });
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
    expect(api.post).toHaveBeenCalledWith('/chatbot/messages', { message: 'New question', pagePath: '/payment-requests' });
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

  it('removes stray Markdown emphasis from answers', async () => {
    window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
    api.get.mockResolvedValue({ messages: [{ role: 'assistant', content: 'Press **Pay now** on the bill.', links: [] }] });
    renderWidget();
    open();
    expect(await screen.findByText('Press Pay now on the bill.')).toBeTruthy();
  });

  it('closes with Escape', async () => {
    renderWidget();
    open();
    fireEvent.keyDown(screen.getByTestId('chat-panel'), { key: 'Escape' });
    expect(screen.queryByTestId('chat-panel')).toBeNull();
  });
});
