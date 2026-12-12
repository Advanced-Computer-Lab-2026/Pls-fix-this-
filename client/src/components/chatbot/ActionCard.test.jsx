// The cards of what the assistant prepared: a study-room booking and a message to the advisor.
// Nothing is booked or sent until the student presses the card's button and then "Yes"; the edited
// text is what is sent; the outcome line the server wrote appears in the chat; a reloaded card shows
// what became of it (booked, sent, failed, discarded, expired) without a button to press again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ChatWidget } from './ChatWidget.jsx';
import { CHAT_ID_KEY } from './useChat.js';
import { ToastProvider } from '../ui';
import { api } from '../../lib/api.js';

vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(), stream: vi.fn(), del: vi.fn(), post: vi.fn(), put: vi.fn() },
}));

vi.mock('thinking-orbs', async () => {
  const { createElement } = await import('react');
  return { ThinkingOrb: ({ state }) => createElement('span', { 'data-testid': 'thinking-orb', 'data-state': state }) };
});

const CHAT_A = 'a'.repeat(24);
const ACTION = 'b'.repeat(24);

const roomCard = (extra = {}) => ({
  type: 'action',
  variant: 'roomBooking',
  actionId: ACTION,
  status: 'proposed',
  details: {
    room: 'C7.201', building: 'C', part: 'C7', floor: 2, date: '2026-12-13', day: 'Sun',
    period: 2, startTime: '10:00', endTime: '11:30', classmates: ['58-1003'],
  },
  ...extra,
});

const DRAFT = 'Dear Dr. Chat,\n\nI am ill and will miss Sunday.\n\nMona';
const messageCard = (extra = {}) => ({
  type: 'action',
  variant: 'advisorMessage',
  actionId: ACTION,
  status: 'proposed',
  details: { to: 'Dr. Chat', body: DRAFT },
  ...extra,
});

const calendarCard = (extra = {}) => ({
  type: 'action',
  variant: 'calendarEvent',
  actionId: ACTION,
  status: 'proposed',
  details: {
    title: 'CSEN 701 quiz 2', date: '2026-12-17', startTime: '10:00', endTime: '11:00', location: 'C7.203',
    calendarName: 'GUC Schedule', timeZone: 'Africa/Cairo',
  },
  ...extra,
});

afterEach(cleanup);

beforeEach(() => {
  vi.resetAllMocks();
  window.sessionStorage.clear();
  api.del.mockResolvedValue(null);
});

// Opens the widget on a chat whose last answer carries this card
async function openWith(card) {
  window.sessionStorage.setItem(CHAT_ID_KEY, CHAT_A);
  api.get.mockResolvedValue({
    messages: [
      { role: 'user', content: 'Question', links: [] },
      { role: 'assistant', content: 'Check the card under this answer.', links: [], cards: [card] },
    ],
  });
  render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/']}>
        <ChatWidget studentType="advising" userName="Mona Adel" />
      </MemoryRouter>
    </ToastProvider>
  );
  fireEvent.click(screen.getByTestId('chat-launcher'));
  await screen.findByText('Question');
}

describe('a study-room booking card', () => {
  it('shows the booking and books it only after "Yes, book it", then shows the outcome line', async () => {
    await openWith(roomCard());
    const card = screen.getByTestId('chat-action-room');
    expect(within(card).getByText('C7.201')).toBeTruthy();
    expect(within(card).getByText(/Sunday 13 Dec · slot 2, 10:00 AM – 11:30 AM/)).toBeTruthy();
    expect(within(card).getByText('You + 58-1003')).toBeTruthy();

    fireEvent.click(within(card).getByTestId('chat-action-go'));
    expect(api.post).not.toHaveBeenCalled();
    const confirm = within(card).getByTestId('chat-action-confirm');
    expect(confirm.textContent).toMatch(/Book C7\.201 for 2 students\? Everyone in the group gets a confirmation email\./);

    api.post.mockResolvedValue({
      card: roomCard({ status: 'done', result: { emailsSent: 2, members: ['Mona Adel', 'Ali Samir'] } }),
      message: { role: 'assistant', content: 'Done: room **C7.201** is booked for you and 1 classmate.', createdAt: '2026-12-12T10:00:00Z' },
    });
    fireEvent.click(within(confirm).getByTestId('chat-action-yes'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/chatbot/actions/${ACTION}/confirm`, undefined));
    // The card is drawn again with its new state (kept in the chat)
    expect(await screen.findByText(/Booked\. A confirmation email went to 2 students\./)).toBeTruthy();
    const booked = screen.getByTestId('chat-action-room');
    expect(within(booked).queryByTestId('chat-action-go')).toBeNull();
    expect(within(booked).getByText('See my bookings').closest('a').getAttribute('href')).toBe('/study-rooms/mine');
    // The outcome line the server added to the chat, at the end of the conversation
    const messages = screen.getAllByTestId('chat-message');
    expect(messages.at(-1).textContent).toMatch(/Done: room C7\.201 is booked/);
  });

  it('cancels the confirmation without asking the server, and "Not now" discards it', async () => {
    await openWith(roomCard());
    const card = screen.getByTestId('chat-action-room');
    fireEvent.click(within(card).getByTestId('chat-action-go'));
    fireEvent.click(within(card).getByText('Cancel'));
    expect(within(card).queryByTestId('chat-action-confirm')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();

    api.post.mockResolvedValue({ card: roomCard({ status: 'dismissed' }) });
    fireEvent.click(within(card).getByTestId('chat-action-dismiss'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/chatbot/actions/${ACTION}/dismiss`, undefined));
    expect(await screen.findByText("You didn't book this room.")).toBeTruthy();
    expect(within(screen.getByTestId('chat-action-room')).queryByTestId('chat-action-go')).toBeNull();
  });

  it("shows why a booking failed, with a question to find another room", async () => {
    await openWith(roomCard({ status: 'failed', error: 'Room C7.201 was just booked by someone else. Please pick another room' }));
    const card = screen.getByTestId('chat-action-room');
    expect(within(card).getByText(/just booked by someone else/)).toBeTruthy();
    expect(within(card).queryByTestId('chat-action-go')).toBeNull();
    api.stream.mockResolvedValue({ reply: 'C7.202 is free.', links: [], cards: [], chatId: CHAT_A });
    fireEvent.click(within(card).getByText('Find me another room'));
    await waitFor(() =>
      expect(api.stream.mock.calls.at(-1)[1].message).toBe('Find me another free room on Sunday 13 Dec in slot 2')
    );
  });

  it('closes the card when the server says it was already done (another tab)', async () => {
    await openWith(roomCard());
    const card = screen.getByTestId('chat-action-room');
    fireEvent.click(within(card).getByTestId('chat-action-go'));
    api.post.mockRejectedValue(Object.assign(new Error('This room is already booked: see My bookings'), { status: 409 }));
    fireEvent.click(within(card).getByTestId('chat-action-yes'));
    expect(await within(card).findByText('This room is already booked: see My bookings')).toBeTruthy();
    expect(within(card).queryByTestId('chat-action-go')).toBeNull();
  });

  it('shows an expired proposal without a button', async () => {
    await openWith(roomCard({ status: 'expired' }));
    const card = screen.getByTestId('chat-action-room');
    expect(within(card).getByText(/has expired/)).toBeTruthy();
    expect(within(card).queryByTestId('chat-action-go')).toBeNull();
  });
});

describe('a message to the advisor', () => {
  it('sends the text as edited on the card, only after "Yes, send it"', async () => {
    await openWith(messageCard());
    const card = screen.getByTestId('chat-action-message');
    expect(within(card).getByText('Dr. Chat')).toBeTruthy();
    const box = within(card).getByTestId('chat-action-text');
    expect(box.value).toBe(DRAFT);
    fireEvent.change(box, { target: { value: '  Dear Dr. Chat, I am ill. Mona  ' } });

    fireEvent.click(within(card).getByTestId('chat-action-go'));
    expect(api.post).not.toHaveBeenCalled();
    const confirm = within(card).getByTestId('chat-action-confirm');
    expect(confirm.textContent).toMatch(/Send this message to Dr\. Chat\? They'll get an email saying you wrote\./);

    api.post.mockResolvedValue({
      card: messageCard({ status: 'done', details: { to: 'Dr. Chat', body: 'Dear Dr. Chat, I am ill. Mona' }, result: { conversationId: 'c'.repeat(24) } }),
      message: { role: 'assistant', content: 'Done: your message was sent to Dr. Chat.' },
    });
    fireEvent.click(within(confirm).getByTestId('chat-action-yes'));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(`/chatbot/actions/${ACTION}/confirm`, { body: 'Dear Dr. Chat, I am ill. Mona' })
    );
    expect(await screen.findByText('Sent to Dr. Chat.')).toBeTruthy();
    const sent = screen.getByTestId('chat-action-message');
    expect(within(sent).queryByTestId('chat-action-text')).toBeNull();
    expect(within(sent).getByText('Dear Dr. Chat, I am ill. Mona')).toBeTruthy();
    expect(within(sent).getByText('Open the chat with your advisor').closest('a').getAttribute('href')).toBe(`/messages?c=${'c'.repeat(24)}`);
    expect(screen.getAllByTestId('chat-message').at(-1).textContent).toMatch(/Done: your message was sent to Dr\. Chat\./);
  });

  it("can't send an empty or too long message", async () => {
    await openWith(messageCard());
    const card = screen.getByTestId('chat-action-message');
    const box = within(card).getByTestId('chat-action-text');
    fireEvent.change(box, { target: { value: '   ' } });
    expect(within(card).getByTestId('chat-action-go').disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'x'.repeat(2001) } });
    expect(within(card).getByTestId('chat-action-go').disabled).toBe(true);
    expect(within(card).getByText('2001 / 2000')).toBeTruthy();
  });

  it('marks the open draft replaced at once when a newer draft arrives', async () => {
    await openWith(messageCard());
    const NEWER = 'c'.repeat(24);
    api.stream.mockResolvedValue({ reply: 'Shorter now.', links: [], cards: [messageCard({ actionId: NEWER, details: { to: 'Dr. Chat', body: 'Short.' } })], chatId: CHAT_A });
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'make it shorter' } });
    fireEvent.click(screen.getByTestId('chat-send'));
    await screen.findByText('Shorter now.');
    const [older, newer] = screen.getAllByTestId('chat-action-message');
    expect(within(older).getByText('A newer draft below replaced this one.')).toBeTruthy();
    expect(within(older).queryByTestId('chat-action-go')).toBeNull();
    expect(within(newer).getByTestId('chat-action-text').value).toBe('Short.');
  });

  it('keeps a sent card sent when a newer draft arrives later', async () => {
    await openWith(messageCard());
    const card = screen.getByTestId('chat-action-message');
    fireEvent.click(within(card).getByTestId('chat-action-go'));
    api.post.mockResolvedValue({
      card: messageCard({ status: 'done', result: { conversationId: 'c'.repeat(24) } }),
      message: { role: 'assistant', content: 'Done: your message was sent to Dr. Chat.' },
    });
    fireEvent.click(within(card).getByTestId('chat-action-yes'));
    await screen.findByText('Sent to Dr. Chat.');

    api.stream.mockResolvedValue({ reply: 'Another draft.', links: [], cards: [messageCard({ actionId: 'd'.repeat(24) })], chatId: CHAT_A });
    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'write another one' } });
    fireEvent.click(screen.getByTestId('chat-send'));
    await screen.findByText('Another draft.');
    const [sent] = screen.getAllByTestId('chat-action-message');
    expect(within(sent).getByText('Sent to Dr. Chat.')).toBeTruthy();
    expect(within(sent).queryByText(/replaced this one/)).toBeNull();
  });

  it('shows a sent message read-only when the chat is reloaded', async () => {
    await openWith(messageCard({ status: 'done', result: { conversationId: 'c'.repeat(24) } }));
    const card = screen.getByTestId('chat-action-message');
    expect(within(card).getByText('Sent to Dr. Chat.')).toBeTruthy();
    expect(within(card).queryByTestId('chat-action-text')).toBeNull();
    expect(within(card).queryByTestId('chat-action-go')).toBeNull();
  });
});

describe('a Google Calendar event card', () => {
  it('shows the one-time event and adds it only after "Yes, add it", with a link to Google', async () => {
    await openWith(calendarCard());
    const card = screen.getByTestId('chat-action-calendar');
    expect(within(card).getByText('CSEN 701 quiz 2')).toBeTruthy();
    expect(within(card).getByText(/Thursday 17 Dec · 10:00 AM – 11:00 AM/)).toBeTruthy();
    expect(within(card).getByText('C7.203')).toBeTruthy();
    expect(within(card).getByText('GUC Schedule · one-time event')).toBeTruthy();

    fireEvent.click(within(card).getByTestId('chat-action-go'));
    expect(api.post).not.toHaveBeenCalled();
    const confirm = within(card).getByTestId('chat-action-confirm');
    expect(confirm.textContent).toMatch(/Add "CSEN 701 quiz 2" to your GUC Schedule calendar in Google\?/);

    const htmlLink = 'https://www.google.com/calendar/event?eid=abc';
    api.post.mockResolvedValue({
      card: calendarCard({ status: 'done', result: { eventId: 'abc', htmlLink } }),
      message: { role: 'assistant', content: 'Done: **CSEN 701 quiz 2** was added.', createdAt: '2026-12-12T10:00:00Z' },
    });
    fireEvent.click(within(confirm).getByTestId('chat-action-yes'));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/chatbot/actions/${ACTION}/confirm`, undefined));
    expect(await screen.findByText(/Added to your GUC Schedule calendar\./)).toBeTruthy();
    const added = screen.getByTestId('chat-action-calendar');
    expect(within(added).queryByTestId('chat-action-go')).toBeNull();
    const link = within(added).getByText('Open in Google Calendar').closest('a');
    expect(link.getAttribute('href')).toBe(htmlLink);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toMatch(/noopener/);
  });

  it('shows why an event was not added, without a button', async () => {
    await openWith(calendarCard({ status: 'failed', error: 'Your Google account is no longer connected. Connect it again to sync' }));
    const card = screen.getByTestId('chat-action-calendar');
    expect(within(card).getByText('The event was not added')).toBeTruthy();
    expect(within(card).getByText(/no longer connected/)).toBeTruthy();
    expect(within(card).queryByTestId('chat-action-go')).toBeNull();
  });
});
