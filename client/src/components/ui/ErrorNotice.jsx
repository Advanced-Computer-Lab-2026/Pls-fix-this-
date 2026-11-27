// An error from the server, kept short: the message (or, for a long list of problems, the first one
// and how many more), with "View details" to see the whole list. A long message without a list is
// clamped to a few lines with "View more".
//   error: an Error from api.js (its details come from the server's `details`), or a plain string
import { useState } from 'react';
import { Notice } from './Details.jsx';
import './ErrorNotice.css';

const LONG_MESSAGE = 220; // characters: longer than this without a list is clamped
const LONG_SUMMARY = 160; // a joined list longer than this is shown as its first problem + "N more"

export function ErrorNotice({ error, title, tone = 'danger' }) {
  const [open, setOpen] = useState(false);
  if (!error) return null;
  const message = typeof error === 'string' ? error : error.message ?? String(error);
  const allDetails = typeof error === 'string' ? [] : Array.isArray(error.details) ? error.details : [];
  // A single problem that is the message itself adds nothing: no "View details" repeating it
  const details = allDetails.length === 1 && String(allDetails[0]).trim() === message.trim() ? [] : allDetails;

  const summary =
    details.length > 1 && message.length > LONG_SUMMARY
      ? `${details[0]} (and ${details.length - 1} more)`
      : message;
  const clamp = !details.length && message.length > LONG_MESSAGE;
  const toggle = (label) => (
    <button type="button" className="error-notice-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
      {label}
    </button>
  );

  return (
    <Notice tone={tone} title={title}>
      <p className={clamp && !open ? 'error-notice-clamp' : undefined}>{summary}</p>
      {details.length > 0 && (
        <>
          {toggle(open ? 'Hide details' : `View details (${details.length})`)}
          {open && (
            <ul className="error-notice-details">
              {details.map((d, i) => (
                <li key={`${i}-${d}`}>{d}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {clamp && toggle(open ? 'View less' : 'View more')}
    </Notice>
  );
}
