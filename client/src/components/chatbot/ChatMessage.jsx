// One message of the conversation: the student's question, or the assistant's answer with
// a pill for each page it pointed to (the server already checked the student may open them). The
// pill carries the page's menu icon and says where the page is in the menu; on hover it fills with
// the accent colour and shows only the icon and the page's name (chatbot.css).
import { Link } from 'react-router-dom';
import { Fragment } from 'react';
import { useState } from 'react';
import { Icon } from '../ui';
import { describeLink } from './chatLinks.js';

// The assistant is told to write plain text; any stray **bold** or *italic* marks are removed
const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(^|\s)\*(\S[^*]*\S|\S)\*(?=\s|$)/g, '$1$2');
const eventsOf = (day) => Array.isArray(day?.events) ? day.events : [];

export function ChatMessage({ message, menu, onNavigate }) {
  const mine = message.role === 'user';
  const visualOnly = !mine && message.cards?.some((card) => card.type === 'heatmapCard');
  return (
    <li className={`chat-message ${mine ? 'is-mine' : 'is-assistant'}`} data-testid="chat-message">
      <span className="visually-hidden">{mine ? 'You said:' : 'Assistant:'}</span>
      {!visualOnly && <p className="chat-bubble">{mine ? message.content : plain(message.content)}</p>}
      {message.cards?.map((card, index) => <PlannerCard key={`${card.type}-${index}`} card={card} />)}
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

function PlannerCard({ card }) {
  const data = card.data ?? {};
  const [selectedDate, setSelectedDate] = useState(null);
  if (card.type === 'deadlineConfirmation') return <div className="chat-planner-card"><strong>Save personal deadline?</strong><span>{data.title}</span><span>{data.date} · {data.category}</span>{data.note && <small>{data.note}</small>}</div>;
  if (card.type === 'weekCard' || card.type === 'dayCard') return <div className="chat-planner-card"><strong>{card.type === 'weekCard' ? 'Your week' : 'Your day'}</strong>{(Array.isArray(data.days) ? data.days : []).map((day) => <span key={day.date}>{day.day} · {day.level} · {eventsOf(day).map((event) => event.title).join(', ') || 'No scheduled events'}</span>)}</div>;
  if (card.type !== 'heatmapCard') return <div className="chat-planner-card"><strong>Planner updated</strong></div>;
  const days = Array.isArray(data.days) ? data.days : [];
  const firstDate = days[0]?.date ? new Date(`${days[0].date}T12:00:00Z`) : null;
  const firstMonday = firstDate ? new Date(firstDate.getTime() - ((firstDate.getUTCDay() + 6) % 7) * 86400000) : null;
  const calculatedRows = Array.from({ length: firstMonday ? Math.ceil((days.length + ((firstDate.getUTCDay() + 6) % 7)) / 7) : 0 }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => days.find((day) => {
      const date = new Date(`${day.date}T12:00:00Z`);
      const offset = Math.round((date - firstMonday) / 86400000);
      return offset === week * 7 + weekday;
    }) ?? null)
  );
  const rows = Array.isArray(data.weeks) && data.weeks.length ? data.weeks : calculatedRows;
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const columns = rows.length;
  return <div className="chat-planner-card chat-heatmap" aria-label="Semester activity heatmap">
    <strong>{data.term?.name} activity</strong>
    <div className="chat-heatmap-table" style={{ '--heatmap-columns': columns }}>
      <span className="chat-heatmap-corner" aria-hidden="true" />
      {rows.map((_, week) => <span className="chat-heatmap-week-label" key={`week-${week}`}>W{week + 1}</span>)}
        {weekdays.map((weekday, weekdayIndex) => <Fragment key={weekday}>
        <span className="chat-heatmap-day-label">{weekday}</span>
        {rows.map((row, week) => { const day = row[(weekdayIndex + 6) % 7]; const level = String(day?.level || 'Light'); const details = day ? `${day.date}: ${level}. ${eventsOf(day).map((event) => event.title).join(', ') || 'No scheduled events'}` : 'No date in this term'; return <button type="button" key={`${weekday}-${week}`} className={`heat-${level.toLowerCase()}${day ? '' : ' is-empty'}${selectedDate === day?.date ? ' is-selected' : ''}`} title={details} aria-label={day ? `${weekday}, week ${week + 1}, ${day.date}, ${level}` : `${weekday}, week ${week + 1}, empty`} aria-pressed={selectedDate === day?.date} onClick={() => day && setSelectedDate(day.date)} />; })}
      </Fragment>)}
    </div>
    {selectedDate && <p className="chat-heatmap-selection">{(() => { const day = days.find((item) => item.date === selectedDate); return `${day.date} · ${day.level} · ${eventsOf(day).map((event) => event.title).join(', ') || 'No scheduled events'}`; })()}</p>}
    <div className="chat-heatmap-legend">{(Array.isArray(data.legend) ? data.legend : ['Light', 'Moderate', 'High', 'Peak']).map((level) => <span key={level}><i className={`heat-${String(level).toLowerCase()}`} />{level}</span>)}</div>
  </div>;
}
