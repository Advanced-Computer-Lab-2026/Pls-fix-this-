// Req 61: the courses an advising student must take again: failed ones and unattended ones
// (absent, or an earlier-semester course never taken). For the advisor's and coordinator's tab.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { DataTable, Spinner, StatusBadge } from '../../components/ui';

const REASONS = {
  failed: { label: 'Failed', tone: 'danger' },
  unattended: { label: 'Unattended', tone: 'warning' },
};

function lastAttemptText(attempt) {
  if (!attempt) return 'Never taken';
  return `${attempt.season} ${attempt.academicYear} · ${attempt.grade} (${attempt.attempt})`;
}

const COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  {
    key: 'reason',
    header: 'Reason',
    render: (row) => {
      const reason = REASONS[row.reason] ?? { label: row.reason };
      return <StatusBadge status={reason.label} tone={reason.tone} testId="mandatory-reason" />;
    },
  },
  { key: 'creditHours', header: 'Hours', numeric: true },
  { key: 'lastAttempt', header: 'Last attempt', render: (row) => lastAttemptText(row.lastAttempt) },
];

export function MandatoryCandidates({ studentId, testId = 'mandatory' }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError('');
    api
      .get(`/advising/students/${studentId}/mandatory-candidates`)
      .then((data) => !cancelled && setRows(data.mandatoryCandidates ?? []))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId]);

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  }
  if (!rows) return <Spinner label="Loading mandatory courses" />;

  return (
    <DataTable
      columns={COLUMNS}
      rows={rows}
      rowKey="courseCode"
      emptyMessage="No mandatory courses"
      caption="Mandatory course candidates"
      testId={testId}
    />
  );
}
