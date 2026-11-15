// Req 31: one schedule as everybody sees it: the group label, the status, the days off and the
// weekly grid. Presentational (a schedule in, no fetching), used by My schedule and by the
// Schedule tab staff see on a student's page.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner, StatusBadge } from '../../components/ui';
import { ScheduleActions } from './ScheduleActions.jsx';
import { DAYS, WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import './schedule.css';

const dayLabel = (key) => DAYS.find((day) => day.key === key)?.label ?? key;

export function ScheduleView({ schedule, testId = 'schedule' }) {
  const facts = [
    { key: 'group', label: 'Group', value: schedule.group ?? '—' },
    { key: 'status', label: 'Status', value: <StatusBadge status={schedule.status} /> },
    { key: 'daysOff', label: 'Days off', value: schedule.daysOff.length ? schedule.daysOff.map(dayLabel).join(', ') : 'None' },
    { key: 'meetings', label: 'Classes a week', value: schedule.slots.length },
  ];
  return (
    <div className="stack">
      <dl className="facts">
        {facts.map((fact) => (
          <div className="fact" key={fact.key}>
            <dt>{fact.label}</dt>
            <dd data-testid={`${testId}-${fact.key}`}>{fact.value}</dd>
          </div>
        ))}
      </dl>
      <WeeklySchedule slots={schedule.slots} testId={`${testId}-week`} />
    </div>
  );
}

// Staff: a student's schedule on their details page (GET /students/:studentId/schedule).
// An Advisor or Coordinator can also process (req 81) or reopen (req 82) an advising schedule here.
export function StudentSchedule({ studentId }) {
  const [schedule, setSchedule] = useState(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSchedule(null);
    setMessage('');
    api
      .get(`/students/${studentId}/schedule`)
      .then((data) => !cancelled && setSchedule(data.schedule))
      // 404: the student has no schedule yet
      .catch((err) => !cancelled && setMessage(err.status === 404 ? 'No schedule yet' : err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (message) {
    return (
      <p className="muted" data-testid="student-schedule-empty">
        {message}
      </p>
    );
  }
  if (!schedule) return <Spinner />;
  return (
    <div className="stack">
      <ScheduleActions schedule={schedule} onChanged={setSchedule} />
      <ScheduleView schedule={schedule} testId="student-schedule" />
    </div>
  );
}
