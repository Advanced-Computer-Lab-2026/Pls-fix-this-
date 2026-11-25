// A week of classes as a grid: the six teaching days down the side, the five GUC periods across.
// Presentational (props in, nothing fetched): My schedule, a student's schedule for staff, swap
// groups, templates and the draft builder all show slots the same way (§16 familiarity).
//
//   <WeeklySchedule slots={slots} />
// A slot: { slotId, courseCode, courseName, type, groupNumber, day, startTime, endTime, room, instructor }
// highlight(slot) -> true marks a slot (e.g. the one a request is about).
import './WeeklySchedule.css';

export const DAYS = [
  { key: 'Sat', label: 'Saturday', short: 'Sat' },
  { key: 'Sun', label: 'Sunday', short: 'Sun' },
  { key: 'Mon', label: 'Monday', short: 'Mon' },
  { key: 'Tue', label: 'Tuesday', short: 'Tue' },
  { key: 'Wed', label: 'Wednesday', short: 'Wed' },
  { key: 'Thu', label: 'Thursday', short: 'Thu' },
];

export const PERIODS = [
  { number: 1, startTime: '08:15', endTime: '09:45' },
  { number: 2, startTime: '10:00', endTime: '11:30' },
  { number: 3, startTime: '11:45', endTime: '13:15' },
  { number: 4, startTime: '13:45', endTime: '15:15' },
  { number: 5, startTime: '15:45', endTime: '17:15' },
];

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const periodOf = (slot) => PERIODS.find((p) => p.startTime === slot.startTime) ?? null;
const inGrid = (slot) => DAYS.some((d) => d.key === slot.day) && periodOf(slot) !== null;
const keyOf = (slot) => slot.slotId ?? slot._id ?? `${slot.courseCode}-${slot.type}-${slot.groupNumber}-${slot.day}-${slot.startTime}`;

function SlotCard({ slot, highlighted, selected, showInstructor, onClick, onDragStart, onDragEnd }) {
  const draggable = Boolean(onDragStart);
  const className = `week-slot week-slot-${String(slot.type).toLowerCase()}${highlighted ? ' is-highlighted' : ''}${selected ? ' is-selected' : ''}${onClick ? ' is-clickable' : ''}${draggable ? ' is-draggable' : ''}`;
  const content = (
    <>
      <span className="week-slot-code">{slot.courseCode}</span>
      {slot.courseName && <span className="week-slot-name">{slot.courseName}</span>}
      <span className="week-slot-meta">
        {slot.type} {slot.groupNumber}
        {slot.room ? ` · ${slot.room}` : ''}
      </span>
      {showInstructor && slot.instructor && <span className="week-slot-meta">{slot.instructor}</span>}
    </>
  );
  // A clickable card acts as a button (keyboard and screen readers reach it). It is a div with the
  // button role, not a <button>, because Firefox won't start a drag from a <button>.
  return onClick ? (
    <div
      role="button"
      tabIndex={0}
      className={className}
      aria-pressed={Boolean(selected)}
      onClick={() => onClick(slot)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(slot);
        }
      }}
      draggable={draggable || undefined}
      onDragStart={
        draggable
          ? (e) => {
              e.dataTransfer.setData('text/plain', String(keyOf(slot)));
              e.dataTransfer.effectAllowed = 'move';
              onDragStart(slot);
            }
          : undefined
      }
      onDragEnd={draggable ? () => onDragEnd?.(slot) : undefined}
    >
      {content}
    </div>
  ) : (
    <div className={className}>{content}</div>
  );
}

// emptyDayText: what a day with none of these slots says ("Day off" for a whole week; a single
// course's week says "No class"). showInstructor: each card also names its lecturer or TA.
// Optional, for editing (Edit offering):
//   onSlotClick(slot): the cards become buttons; selected(slot) -> true rings the chosen one
//   freeTimes: [{ day, startTime, endTime, warnings?, chosen?, label? }] cells offered to the chosen
//   slot, each a button (freeLabel, or its own label) calling onFreeClick(time); chosen: true shows
//   it as picked (e.g. a time the student prefers, My schedule). freeMark: the sign before the
//   label ('✓'; empty for none)
//   onSlotDragStart(slot) / onSlotDragEnd(slot): the cards can also be dragged (e.g. onto a delete
//   bin, Edit offering); the drag carries the slot's id as text
export function WeeklySchedule({
  slots = [],
  highlight,
  emptyText = 'No classes yet.',
  emptyDayText = 'Day off',
  showInstructor = false,
  onSlotClick,
  selected,
  freeTimes = [],
  onFreeClick,
  freeLabel = 'Free',
  freeMark = '✓',
  onSlotDragStart,
  onSlotDragEnd,
}) {
  const placed = slots.filter(inGrid);
  const unplaced = slots.filter((s) => !inGrid(s));
  const at = (day, period) => placed.filter((s) => s.day === day.key && periodOf(s) === period);
  const freeAt = (day, period) => freeTimes.find((t) => t.day === day.key && t.startTime === period.startTime);

  if (!slots.length && !freeTimes.length) return <p className="week-empty text-callout text-secondary">{emptyText}</p>;

  return (
    <div className="week">
      {/* The grid scrolls sideways inside this box on narrow screens; the page never does */}
      <div className="week-scroll" tabIndex={0} role="group" aria-label="Weekly schedule">
        <table className="week-table">
          <thead>
            <tr>
              <th scope="col" className="week-corner">
                <span className="visually-hidden">Day</span>
              </th>
              {PERIODS.map((p) => (
                <th scope="col" key={p.number}>
                  <span className="week-period-name">{ORDINALS[p.number - 1]}</span>
                  <span className="week-period-time tabular">
                    {p.startTime}–{p.endTime}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day) => {
              const dayOff = !placed.some((s) => s.day === day.key) && !freeTimes.some((t) => t.day === day.key);
              return (
                <tr key={day.key}>
                  <th scope="row">{day.label}</th>
                  {dayOff ? (
                    <td colSpan={PERIODS.length} className="week-day-off">
                      {emptyDayText}
                    </td>
                  ) : (
                    PERIODS.map((p) => {
                      const free = freeAt(day, p);
                      return (
                        <td key={p.number}>
                          {at(day, p).map((slot) => (
                            <SlotCard
                              key={keyOf(slot)}
                              slot={slot}
                              highlighted={highlight?.(slot)}
                              selected={selected?.(slot)}
                              showInstructor={showInstructor}
                              onClick={onSlotClick}
                              onDragStart={onSlotDragStart}
                              onDragEnd={onSlotDragEnd}
                            />
                          ))}
                          {free && (
                            <button
                              type="button"
                              className={`week-free${free.warnings?.length ? ' has-warning' : ''}${free.chosen ? ' is-chosen' : ''}`}
                              title={free.warnings?.length ? free.warnings.join(' ') : undefined}
                              aria-pressed={free.chosen === undefined ? undefined : free.chosen}
                              onClick={() => onFreeClick?.(free)}
                            >
                              {free.warnings?.length ? '⚠ ' : freeMark ? `${freeMark} ` : ''}
                              {free.label ?? freeLabel}
                              <span className="visually-hidden">
                                {' '}
                                {day.label} {p.startTime}
                              </span>
                            </button>
                          )}
                        </td>
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Nothing is hidden: a class outside the five periods is listed with its own time */}
      {unplaced.length > 0 && (
        <div className="week-other">
          <h3 className="text-footnote">Other times</h3>
          <ul className="text-footnote">
            {unplaced.map((s) => (
              <li key={keyOf(s)}>
                {s.day} {s.startTime}–{s.endTime}: {s.courseCode} {s.type} {s.groupNumber}
                {s.room ? `, ${s.room}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
