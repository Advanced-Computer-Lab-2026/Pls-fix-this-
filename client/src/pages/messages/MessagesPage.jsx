// Advisor chat (mockup option C): the inbox on the left, the open conversation on the right.
//   Advisors: their conversations with students (search, Unread, Major, Semester), and New message
//   to start one with any of their current advising students.
//   Advising students: their conversation with their advisor (and older, read-only ones), no search;
//   with no conversation yet, a Message my advisor button. A sick-leave cover opens a chat with the
//   temporary advisor by itself, with a line saying so (a system line: centred, nobody's message).
// A conversation with a former advisor or student stays in the list, marked Read-only.
// The list and the open chat are checked every 5 seconds; opening a chat marks it seen.
//   /messages?c=<conversation id>
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { MESSAGES_POLL_MS, useMessages, useVisiblePolling } from '../../session/MessagesContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, Icon, Notice, SearchField, Skeleton, Toolbar, useToast } from '../../components/ui';
import { FilterMenu, FilterSelect } from '../../components/ui/Toolbar.jsx';
import { PersonAvatar } from '../../components/ui/PersonCell.jsx';
import { MessageButton, openChat } from './MessageButton.jsx';
import './messages.css';

const MAX_LENGTH = 2000;
const WIDE = '(min-width: 900px)';

// ---------- dates ----------
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysAgo = (date) => Math.round((startOfDay(new Date()) - startOfDay(new Date(date))) / 86_400_000);
const clock = (date) => new Date(date).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// In the list: 09:24, Yesterday, Sun, 14 Sep
function listTime(date) {
  if (!date) return '';
  const days = daysAgo(date);
  if (days === 0) return clock(date);
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(date).toLocaleDateString('en-GB', { weekday: 'short' });
  return new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// Between messages: Today, Yesterday, Sunday 14 September
function dayLabel(date) {
  const days = daysAgo(date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? '';
const personLine = (p, temporary) => (p?.role === 'student'
  ? [p.studentId, p.major && `${p.major} · Semester ${p.semester}`].filter(Boolean).join(' · ')
  : temporary ? 'Temporary advisor' : 'Your advisor');

export function MessagesPage() {
  const { user, isAdvisingStudent } = useSession();
  const messages = useMessages();
  const advisor = user.role === 'advisor';
  const [query, setQuery] = useQueryState();
  const [list, setList] = useState(null);
  const [listError, setListError] = useState(null);
  const [newChat, setNewChat] = useState(false);
  const wide = useWide();

  async function loadList() {
    try {
      const { conversations } = await api.get('/conversations');
      setList(conversations);
      setListError(null);
    } catch (err) {
      setListError(err);
    }
  }
  useVisiblePolling(loadList, MESSAGES_POLL_MS);

  // On a wide screen the first conversation opens by itself (as in the mockup); a phone shows the list
  useEffect(() => {
    if (!query.c && wide && list?.length) setQuery({ c: list[0].id });
  }, [query.c, wide, list]); // eslint-disable-line react-hooks/exhaustive-deps

  if (user.role === 'student' && !isAdvisingStudent) return <Navigate to="/" replace />;

  const search = (query.search ?? '').toLowerCase();
  const shown = (list ?? []).filter(
    (c) =>
      (!search || `${c.with?.fullName ?? ''} ${c.with?.studentId ?? ''}`.toLowerCase().includes(search)) &&
      (!query.unread || c.unreadCount > 0) &&
      (!query.major || c.with?.major === query.major) &&
      (!query.semester || String(c.with?.semester) === query.semester)
  );
  const unreadChats = (list ?? []).filter((c) => c.unreadCount > 0).length;
  const majors = [...new Set((list ?? []).map((c) => c.with?.major).filter(Boolean))].sort();
  const semesters = [...new Set((list ?? []).map((c) => c.with?.semester).filter(Boolean))].sort((a, b) => a - b);
  const selected = (list ?? []).find((c) => String(c.id) === String(query.c)) ?? null;

  const select = (id) => setQuery({ c: id });
  const afterChange = () => {
    loadList();
    messages?.refresh();
  };

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle={
          list
            ? `${list.length} conversation${list.length === 1 ? '' : 's'} · ${unreadChats} with unread messages`
            : advisor
              ? 'Chat with your advising students.'
              : 'Chat with your advisor.'
        }
        actions={
          advisor && (
            <Button variant="primary" icon="plus" onClick={() => setNewChat(true)}>
              New message
            </Button>
          )
        }
      />
      {listError && !list && <Notice tone="danger">{listError.message}</Notice>}

      <div className={`inbox panel${query.c ? ' has-open' : ''}`}>
        {/* The conversations */}
        <section className="inbox-side" aria-label="Conversations">
          {advisor && (
            <Toolbar>
              <SearchField value={query.search ?? ''} onChange={(v) => setQuery({ search: v })} placeholder="Search by name or ID" label="Search conversations" />
            </Toolbar>
          )}
          <div className="inbox-chips">
            <button type="button" className={`filter-chip inbox-unread${query.unread ? ' is-set' : ''}`} aria-pressed={Boolean(query.unread)} onClick={() => setQuery({ unread: query.unread ? '' : '1' })}>
              <span className="inbox-unread-dot" aria-hidden="true" />
              Unread
              <span className="inbox-unread-count">{unreadChats}</span>
            </button>
            {advisor && (
              <>
                <FilterMenu label="Major" value={query.major ?? ''} onChange={(v) => setQuery({ major: v })} options={majors.map((m) => ({ value: m, label: m }))} />
                <FilterMenu label="Semester" value={query.semester ?? ''} onChange={(v) => setQuery({ semester: v })} options={semesters.map((s) => ({ value: String(s), label: `Semester ${s}` }))} />
              </>
            )}
          </div>

          {!list ? (
            <div className="inbox-loading">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} width="100%" height="3.5rem" radius="var(--radius-md)" />
              ))}
            </div>
          ) : list.length === 0 ? (
            <EmptyState
              icon="messages"
              title="No conversations yet"
              action={advisor ? <Button icon="plus" onClick={() => setNewChat(true)}>New message</Button> : null}
            >
              {advisor ? 'Start one with any of your advising students.' : 'Ask your advisor anything about your schedule or studies.'}
            </EmptyState>
          ) : shown.length === 0 ? (
            <p className="inbox-empty">No conversation matches these filters.</p>
          ) : (
            <ul className="inbox-list">
              {shown.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`inbox-item${String(c.id) === String(query.c) ? ' is-selected' : ''}${c.unreadCount ? ' is-unread' : ''}`}
                    aria-current={String(c.id) === String(query.c) ? 'true' : undefined}
                    onClick={() => select(c.id)}
                  >
                    <PersonAvatar name={c.with?.fullName} />
                    <span className="inbox-item-text">
                      <span className="inbox-item-line">
                        <strong className="inbox-item-name">{c.with?.fullName ?? 'Former user'}</strong>
                        <span className="inbox-item-time">{listTime(c.lastMessage?.at ?? c.createdAt)}</span>
                      </span>
                      <span className="inbox-item-line">
                        <span className="inbox-item-preview">
                          {c.lastMessage ? `${c.lastMessage.mine ? 'You: ' : ''}${c.lastMessage.preview}` : 'No messages yet'}
                        </span>
                        {c.unreadCount > 0 && <span className="inbox-count" aria-label={`${c.unreadCount} unread`}>{c.unreadCount}</span>}
                      </span>
                      <span className="inbox-item-meta">
                        {personLine(c.with, c.temporary)}
                        {!c.active && <Badge>Read-only</Badge>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* The open conversation */}
        {selected ? (
          <Thread key={selected.id} conversation={selected} onBack={() => setQuery({ c: '' })} onChange={afterChange} />
        ) : (
          <section className="chat chat-placeholder">
            <Icon name="messages" size={28} />
            <p>{list?.length ? 'Pick a conversation to read and send messages.' : advisor ? 'Your conversations with students show here.' : 'You have no messages yet.'}</p>
            {/* A student with no conversation at all starts one with their advisor */}
            {!advisor && list?.length === 0 && <MessageButton size="md" variant="primary">Message my advisor</MessageButton>}
          </section>
        )}
      </div>

      {newChat && (
        <NewMessageDialog
          userId={user.id}
          chatWith={new Set((list ?? []).filter((c) => c.active).map((c) => c.with?.studentId))}
          onClose={() => setNewChat(false)}
          onOpened={(conversation) => {
            setNewChat(false);
            loadList().then(() => select(conversation.id));
          }}
        />
      )}
    </>
  );
}

// ---------- one conversation ----------
function Thread({ conversation, onBack, onChange }) {
  const toast = useToast();
  const [thread, setThread] = useState({ messages: null, hasMore: false });
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState(null); // { id, body }
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const scrollRef = useRef(null);
  const stickToEnd = useRef(true);
  const reading = useRef(false);
  const other = conversation.with;
  const active = conversation.active;

  // The newest page, merged with the older pages already loaded; then mark what came in as seen
  async function load() {
    try {
      const page = await api.get(`/conversations/${conversation.id}/messages`);
      setThread((t) => {
        const oldest = page.messages[0]?.createdAt;
        const older = (t.messages ?? []).filter((m) => oldest && new Date(m.createdAt) < new Date(oldest));
        return { messages: [...older, ...page.messages], hasMore: older.length ? t.hasMore : page.hasMore };
      });
      setError(null);
      if (page.conversation.unreadCount > 0 && document.visibilityState === 'visible' && !reading.current) {
        reading.current = true;
        await api.post(`/conversations/${conversation.id}/read`).finally(() => {
          reading.current = false;
        });
        onChange();
      }
    } catch (err) {
      setError(err);
    }
  }
  useVisiblePolling(load, MESSAGES_POLL_MS);

  async function loadOlder() {
    setLoadingOlder(true);
    try {
      const page = await api.get(`/conversations/${conversation.id}/messages`, { before: thread.messages[0].createdAt });
      stickToEnd.current = false;
      setThread((t) => ({ messages: [...page.messages, ...t.messages], hasMore: page.hasMore }));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingOlder(false);
    }
  }

  // Stay at the newest message unless the reader scrolled up to read older ones
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToEnd.current) el.scrollTop = el.scrollHeight;
  }, [thread.messages]);
  const onScroll = () => {
    const el = scrollRef.current;
    stickToEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  // Replaces one message with the server's copy
  const put = (message) => setThread((t) => ({ ...t, messages: t.messages.map((m) => (m.id === message.id ? message : m)) }));

  async function send(event) {
    event?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    // The box empties at once, so the next message can be typed while this one is sent; it is put
    // back only if sending fails (and nothing new was typed meanwhile)
    setText('');
    try {
      const { message } = await api.post(`/conversations/${conversation.id}/messages`, { body });
      stickToEnd.current = true;
      // A check that ran meanwhile may have brought it in already
      setThread((t) => (t.messages?.some((m) => m.id === message.id) ? t : { ...t, messages: [...(t.messages ?? []), message] }));
      onChange();
    } catch (err) {
      setText((current) => current || body);
      toast.error(err.message);
    } finally {
      setSending(false);
    }
  }

  async function saveEdit() {
    const body = editing.body.trim();
    if (!body) return;
    setBusy(true);
    try {
      const { message } = await api.patch(`/conversations/${conversation.id}/messages/${editing.id}`, { body });
      put(message);
      setEditing(null);
      onChange();
    } catch (err) {
      toast.error(err.message);
      load();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const { message } = await api.del(`/conversations/${conversation.id}/messages/${deleting.id}`);
      put(message);
      onChange();
    } catch (err) {
      toast.error(err.message);
      load();
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  // The messages with a day line wherever the day changes
  const items = useMemo(() => {
    const out = [];
    let day = '';
    for (const m of thread.messages ?? []) {
      const d = new Date(m.createdAt).toDateString();
      if (d !== day) out.push({ day: dayLabel(m.createdAt), key: `day-${d}` });
      day = d;
      out.push({ m, key: m.id });
    }
    return out;
  }, [thread.messages]);

  const changeable = (m) => active && m.mine && !m.seen && !m.deleted;

  return (
    <section className="chat" aria-label={`Conversation with ${other?.fullName ?? 'former user'}`}>
      <header className="chat-head">
        <Button variant="plain" icon="chevron-left" iconOnly label="Back to conversations" className="chat-back" onClick={onBack} />
        <PersonAvatar name={other?.fullName} />
        <span className="chat-head-text">
          <strong>{other?.fullName ?? 'Former user'}</strong>
          <span className="text-footnote text-secondary">{personLine(other, conversation.temporary)}</span>
        </span>
        {!active && <Badge>Read-only</Badge>}
      </header>

      <div className="chat-messages" ref={scrollRef} onScroll={onScroll}>
        {error && !thread.messages && <Notice tone="danger">{error.message}</Notice>}
        {!thread.messages && !error ? (
          <div className="chat-loading">
            <Skeleton width="60%" height="2.5rem" radius="var(--radius-lg)" />
            <Skeleton width="45%" height="2.5rem" radius="var(--radius-lg)" />
          </div>
        ) : thread.messages?.length === 0 ? (
          <p className="chat-empty">No messages yet. {active ? `Say hello to ${firstName(other?.fullName)}.` : ''}</p>
        ) : (
          <>
            {thread.hasMore && (
              <div className="chat-older">
                <Button size="sm" loading={loadingOlder} onClick={loadOlder}>
                  Show earlier messages
                </Button>
              </div>
            )}
            {items.map((item) =>
              item.day ? (
                <p key={item.key} className="chat-day">
                  <span>{item.day}</span>
                </p>
              ) : item.m.system ? (
                // A system line (e.g. a temporary advisor): centred, nobody's message
                <p key={item.key} className="chat-system">
                  <Icon name="info" size={14} />
                  <span>{item.m.body}</span>
                </p>
              ) : (
                <div key={item.key} className={`chat-message${item.m.mine ? ' is-mine' : ''}${item.m.deleted ? ' is-deleted' : ''}`}>
                  {editing?.id === item.m.id ? (
                    <div className="chat-edit">
                      <textarea
                        className="input"
                        value={editing.body}
                        maxLength={MAX_LENGTH}
                        aria-label="Edit message"
                        autoFocus
                        onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            saveEdit();
                          }
                          if (e.key === 'Escape') setEditing(null);
                        }}
                      />
                      <span className="chat-edit-actions">
                        <Button size="sm" variant="plain" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" variant="primary" loading={busy} disabled={!editing.body.trim()} onClick={saveEdit}>
                          Save
                        </Button>
                      </span>
                    </div>
                  ) : (
                    <div className="chat-bubble">{item.m.deleted ? <em>Message deleted</em> : item.m.body}</div>
                  )}
                  <span className="chat-meta">
                    {clock(item.m.createdAt)}
                    {item.m.edited && ' · Edited'}
                    {item.m.mine && !item.m.deleted && (item.m.seen ? ' · Seen' : ' · Sent')}
                    {changeable(item.m) && editing?.id !== item.m.id && (
                      <span className="chat-actions">
                        <button type="button" onClick={() => setEditing({ id: item.m.id, body: item.m.body })}>
                          Edit
                        </button>
                        <button type="button" onClick={() => setDeleting(item.m)}>
                          Delete
                        </button>
                      </span>
                    )}
                  </span>
                </div>
              )
            )}
          </>
        )}
      </div>

      {active ? (
        <form className="chat-compose" onSubmit={send}>
          <textarea
            className="input chat-input"
            rows={1}
            value={text}
            maxLength={MAX_LENGTH}
            placeholder={`Message ${firstName(other?.fullName)}…`}
            aria-label={`Message to ${other?.fullName ?? 'them'}`}
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) send(e);
            }}
          />
          {text.length > MAX_LENGTH - 200 && (
            <span className="chat-counter text-footnote">
              {text.length} / {MAX_LENGTH}
            </span>
          )}
          <Button type="submit" variant="primary" icon="send" loading={sending} disabled={!text.trim()}>
            Send
          </Button>
        </form>
      ) : (
        <p className="chat-readonly">
          <Icon name="info" size={16} />
          {conversation.readOnlyReason ?? 'This conversation is read-only.'} You can still read it.
        </p>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        destructive
        title="Delete this message?"
        message={`${other?.fullName ?? 'They'} haven’t seen it yet. It will show as “Message deleted”.`}
        confirmLabel="Delete message"
        loading={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}

// ---------- New message (advisors): pick one of your current advising students ----------
// Search, Major, Semester, and No chat yet (students without an active conversation with you).
// chatWith: the student IDs you already have an active conversation with (picking one opens it).
// The filters are the plain selects: a menu drawn over the page would sit behind the modal dialog.
function NewMessageDialog({ userId, chatWith, onClose, onOpened }) {
  const toast = useToast();
  const [students, setStudents] = useState(null);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [major, setMajor] = useState('');
  const [semester, setSemester] = useState('');
  const [noChat, setNoChat] = useState(false);
  const [opening, setOpening] = useState(null);

  useEffect(() => {
    api
      .get('/advising/students', { advisor: userId })
      .then((d) => setStudents(d.students))
      .catch(setError);
  }, [userId]);

  const term = search.trim().toLowerCase();
  const shown = (students ?? []).filter(
    (s) =>
      (!term || `${s.fullName} ${s.studentId}`.toLowerCase().includes(term)) &&
      (!major || s.major === major) &&
      (!semester || String(s.currentSemester) === semester) &&
      (!noChat || !chatWith.has(s.studentId))
  );
  const majors = [...new Set((students ?? []).map((s) => s.major).filter(Boolean))].sort();
  const semesters = [...new Set((students ?? []).map((s) => s.currentSemester).filter(Boolean))].sort((a, b) => a - b);
  const withoutChat = (students ?? []).filter((s) => !chatWith.has(s.studentId)).length;
  const filtered = Boolean(term || major || semester || noChat);

  async function open(student) {
    setOpening(student.studentId);
    try {
      onOpened(await openChat({ studentId: student.studentId }));
    } catch (err) {
      toast.error(err.message);
      setOpening(null);
    }
  }

  return (
    <Dialog open title="New message" description="Choose one of your advising students." onClose={onClose} cancelLabel="Close">
      <div className="stack-sm">
        <input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or ID" aria-label="Search your students" autoFocus />
        <div className="new-chat-filters">
          <FilterSelect label="Major" value={major} onChange={setMajor} options={majors.map((m) => ({ value: m, label: m }))} />
          <FilterSelect label="Semester" value={semester} onChange={setSemester} options={semesters.map((n) => ({ value: String(n), label: `Semester ${n}` }))} />
          <button type="button" className={`filter-chip new-chat-toggle${noChat ? ' is-set' : ''}`} aria-pressed={noChat} onClick={() => setNoChat(!noChat)}>
            {noChat && <Icon name="check" size={14} />}
            No chat yet ({withoutChat})
          </button>
        </div>
        {error && <Notice tone="danger">{error.message}</Notice>}
        {!students && !error ? (
          <Skeleton width="100%" height="8rem" radius="var(--radius-md)" />
        ) : shown.length === 0 ? (
          <p className="text-callout text-secondary">{students?.length ? (filtered ? 'No student matches these filters.' : 'No student matches.') : 'You have no advising students yet.'}</p>
        ) : (
          <ul className="new-chat-list">
            {shown.map((s) => (
              <li key={s.studentId}>
                <button type="button" className="new-chat-item" disabled={Boolean(opening)} onClick={() => open(s)}>
                  <PersonAvatar name={s.fullName} />
                  <span className="inbox-item-text">
                    <strong>{s.fullName}</strong>
                    <span className="text-footnote text-secondary">
                      {s.studentId} · {s.major} · Semester {s.currentSemester}
                    </span>
                  </span>
                  {chatWith.has(s.studentId) && opening !== s.studentId && <Badge>Has a chat</Badge>}
                  {opening === s.studentId ? <span className="text-footnote text-secondary">Opening…</span> : <Icon name="chevron-right" size={16} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

// Is the screen wide enough for the list and the chat side by side?
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const on = () => setWide(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return wide;
}
