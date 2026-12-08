import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChatWidget } from './ChatWidget.jsx';
import { api } from '../../lib/api.js';

// The widget only talks to /api/chatbot through lib/api.js
vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(), post: vi.fn(), del: vi.fn() },
}));

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({ messages: [] });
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

describe('ChatWidget', () => {
  it('opens from the launcher, loads the conversation once and suggests questions for the student type', async () => {
    renderWidget({ studentType: 'normal' });
    expect(screen.queryByTestId('chat-panel')).toBeNull();
    open();
    expect(screen.getByTestId('chat-panel')).toBeTruthy();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/chatbot/conversation'));
    const suggestions = await screen.findAllByTestId('chat-suggestion');
    expect(suggestions.map((button) => button.textContent)).toContain('How do I swap groups?');
  });

  it('sends the question with the page it was asked from and shows the answer with its page links', async () => {
    api.post.mockResolvedValue({
      reply: 'Open Payment requests and press Pay now.',
      links: [{ label: 'Payment requests', to: '/payment-requests' }],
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

  it('restores the earlier messages and starts over', async () => {
    api.get.mockResolvedValue({
      messages: [
        { role: 'user', content: 'Hi', links: [] },
        { role: 'assistant', content: 'Hello! How can I help?', links: [] },
      ],
    });
    api.del.mockResolvedValue(null);
    renderWidget();
    open();
    expect(await screen.findByText('Hello! How can I help?')).toBeTruthy();

    fireEvent.click(screen.getByTestId('chat-reset'));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/chatbot/conversation'));
    await waitFor(() => expect(screen.queryAllByTestId('chat-message')).toHaveLength(0));
  });

  it('removes stray Markdown emphasis from answers', async () => {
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
