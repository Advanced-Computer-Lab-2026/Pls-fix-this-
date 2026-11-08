// A week of classes as a grid: the six teaching days down the side, the five GUC periods across
// the top. Presentational only (props in, no fetching), so every page that has a list of slots can
// show it: My schedule, a student's schedule for staff, swap groups, the template builder.
//
//   <WeeklySchedule slots={schedule.slots} testId="schedule-week" />
//
// A slot: { slotId, courseCode, courseName, type, groupNumber, day, startTime, endTime, room, instructor }
import './WeeklySchedule.css';

export const DAYS = [
  { key: 'Sat', label: 'Saturday' },
  { key: 'Sun', label: 'Sunday' },
  { key: 'Mon', label: 'Monday' },
  { key: 'Tue', label: 'Tuesday' },
  { key: 'Wed', label: 'Wednesday' },
  { key: 'Thu', label: 'Thursday' },
];

// The five teaching periods of a GUC day
export const PERIODS = [
  { number: 1, startTime: '08:15', endTime: '09:45' },
  { number: 2, startTime: '10:00', endTime: '11:30' },
  { number: 3, startTime: '11:45', endTime: '13:15' },
  { number: 4, startTime: '13:45', endTime: '15:15' },
  { number: 5, startTime: '15:45', endTime: '17:15' },
];

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const WEEKDAY_KEYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Where this moment falls in the week: { day: 'Sun', period: 5 } (period null outside the five
// periods). Pure: `now` is a parameter, so the same moment always gives the same answer.
export function nowInWeek(now = new Date()) {
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const period = PERIODS.find((p) => clock >= p.startTime && clock < p.endTime);
  return { day: WEEKDAY_KEYS[now.getDay()], period: period?.number ?? null };
}

// Which period a slot sits in (by its start time), or null when its time is not a GUC period
const periodOf = (slot) => PERIODS.find((period) => period.startTime === slot.startTime) ?? null;
const inGrid = (slot) => DAYS.some((day) => day.key === slot.day) && periodOf(slot) !== null;

function SlotCard({ slot, isNow, testId }) {
  return (
    <div
      className={`week-slot week-slot-${String(slot.type).toLowerCase()} ${isNow ? 'is-now' : ''}`}
      title={slot.instructor ? `${slot.courseName} · ${slot.instructor}` : slot.courseName}
      data-testid={`${testId}-slot`}
    >
      <span className="week-slot-code">{slot.courseCode}</span>
      <span className="week-slot-name">{slot.courseName}</span>
      <span className="week-slot-meta">
        {slot.type} {slot.groupNumber}
        {slot.room ? ` · ${slot.room}` : ''}
      </span>
    </div>
  );
}

// variant="portal": the student pages' look (charcoal lectures, mint tutorials, outlined labs).
// now (from nowInWeek()): tints today's row and rings the class happening at this moment.
export function WeeklySchedule({ slots = [], testId = 'week', variant, now }) {
  const placed = slots.filter(inGrid);
  const unplaced = slots.filter((slot) => !inGrid(slot));
  const at = (day, period) => placed.filter((slot) => slot.day === day.key && periodOf(slot) === period);

  return (
    <div className={`week ${variant ? `week-${variant}` : ''}`} data-testid={testId}>
      {/* The grid scrolls sideways inside this box on narrow screens; the page itself never does */}
      <div className="week-scroll" tabIndex={0} role="group" aria-label="Weekly schedule">
        <table className="week-table">
          <thead>
            <tr>
              <th scope="col" className="week-corner">
                <span className="visually-hidden">Day</span>
              </th>
              {PERIODS.map((period) => (
                <th scope="col" key={period.number}>
                  <span className="week-period-name">{ORDINALS[period.number - 1]}</span>
                  <span className="week-period-time">
                    {period.startTime}–{period.endTime}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAYS.map((day) => {
              const dayOff = !placed.some((slot) => slot.day === day.key);
              const isToday = now?.day === day.key;
              return (
                <tr
                  key={day.key}
                  data-testid={`${testId}-day-${day.key}`}
                  data-day-off={dayOff || undefined}
                  data-today={isToday || undefined}
                  aria-current={isToday ? 'date' : undefined}
                >
                  <th scope="row">
                    {day.label}
                    {isToday && <span className="week-today-tag">Today</span>}
                  </th>
                  {dayOff ? (
                    <td colSpan={PERIODS.length} className="week-day-off">
                      Day off
                    </td>
                  ) : (
                    PERIODS.map((period) => (
                      <td key={period.number} data-testid={`${testId}-cell-${day.key}-${period.number}`}>
                        {at(day, period).map((slot) => (
                          <SlotCard
                            key={slot.slotId ?? `${slot.courseCode}-${slot.type}-${slot.groupNumber}`}
                            slot={slot}
                            isNow={isToday && now?.period === period.number}
                            testId={testId}
                          />
                        ))}
                      </td>
                    ))
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Nothing is hidden: a class outside the five periods is listed with its own time */}
      {unplaced.length > 0 && (
        <div className="week-other" data-testid={`${testId}-other`}>
          <h3>Other times</h3>
          <ul>
            {unplaced.map((slot) => (
              <li key={slot.slotId ?? `${slot.courseCode}-${slot.day}-${slot.startTime}`}>
                {slot.day} {slot.startTime}–{slot.endTime}: {slot.courseCode} {slot.courseName}, {slot.type} {slot.groupNumber}
                {slot.room ? `, ${slot.room}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
