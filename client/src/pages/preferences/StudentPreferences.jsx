// Req 58: an advising student's preferences for a term, read-only, for the advisor's and the
// coordinator's tab. The term is kept in the URL (?termId=) by TermPicker.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Spinner } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { PreferencesView } from './PreferencesView.jsx';
import './preferences.css';

export function StudentPreferences({ studentId, testId = 'student-prefs' }) {
  const [query] = useQueryState();
  const termId = query.termId;
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!termId) return undefined;
    let cancelled = false;
    setResult(null);
    setError('');
    api
      .get(`/schedule-preferences/students/${studentId}/terms/${termId}`)
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [studentId, termId]);

  let body;
  if (error) {
    body = (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  } else if (!termId || !result) {
    body = <Spinner label="Loading preferences" />;
  } else if (!result.preferences) {
    body = (
      <p className="muted" data-testid={`${testId}-empty`}>
        {result.message ?? 'No preferences submitted'}
      </p>
    );
  } else {
    body = <PreferencesView preferences={result.preferences} testId={`${testId}-view`} />;
  }

  return (
    <div className="stack" data-testid={testId}>
      <div className="prefs-term">
        <TermPicker testId={`${testId}-term`} />
      </div>
      {body}
    </div>
  );
}
