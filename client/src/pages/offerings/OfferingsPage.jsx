// Reqs 23, 27: the course offerings of one academic term. The term and the status filter live in
// the URL. A row opens the offering with all of its slots; each row can be published or taken back
// to draft, and "Publish all drafts" does every draft of the term and reports what was refused.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { Button, DataTable, Field, StatusBadge, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { STATUSES, groupCountsText, groupsText } from './offeringFields.js';
import './offerings.css';
// Req 24: copy a previous term's offerings into this term
import { DuplicateOfferingsDialog } from './DuplicateOfferingsDialog.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'draft', label: 'Draft' },
  { value: 'published', label: 'Published' },
];

// onToggle(offering) publishes a draft or takes a published offering back to draft (req 27)
const columns = (onToggle, busyId) => [
  {
    key: 'course',
    header: 'Course',
    render: (offering) => (
      // one element, so the code and the name stay together when rows become cards on a phone
      <span>
        <span className="tabular offering-code">{offering.course.code}</span> {offering.course.name}
      </span>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (offering) => (
      <StatusBadge status={STATUSES[offering.status]?.label ?? offering.status} tone={STATUSES[offering.status]?.tone} testId="offerings-status" />
    ),
  },
  { key: 'eligibleGroups', header: 'Eligible groups', render: (offering) => groupsText(offering.eligibleGroups) },
  { key: 'instructors', header: 'Instructors', render: (offering) => offering.instructors.map((instructor) => instructor.name).join(', ') || '—' },
  { key: 'groupCounts', header: 'Groups', render: (offering) => groupCountsText(offering.groupCounts) },
  {
    key: 'publish',
    header: 'Publishing',
    render: (offering) => (
      // the row itself opens the offering: keep the button's click and keys to the button
      <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onToggle(offering)}
          loading={busyId === offering._id}
          disabled={Boolean(busyId)}
          aria-label={`${offering.status === 'published' ? 'Unpublish' : 'Publish'} ${offering.course.code}`}
          testId="offerings-publish"
        >
          {offering.status === 'published' ? 'Unpublish' : 'Publish'}
        </Button>
      </span>
    ),
  },
];

export function OfferingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useQueryState();
  const [offerings, setOfferings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const toast = useToast();
  const [busyId, setBusyId] = useState(''); // the offering being published, or 'all'
  const [outcome, setOutcome] = useState(null); // what "Publish all drafts" did
  const [duplicating, setDuplicating] = useState(false); // req 24: the copy dialog is open

  const { termId, status } = query;
  const load = useCallback(
    ({ quiet = false } = {}) => {
      if (!termId) return undefined; // the term picker puts its default into the URL first
      const id = ++requestId.current;
      if (!quiet) setLoading(true);
      setError('');
      return api
        .get('/course-offerings', { termId, status })
        .then((data) => id === requestId.current && setOfferings(data.offerings))
        .catch((err) => {
          if (id !== requestId.current) return;
          setOfferings([]);
          setError(err.message);
        })
        .finally(() => id === requestId.current && setLoading(false));
    },
    [termId, status]
  );
  useEffect(() => {
    setOutcome(null);
    load();
  }, [load]);

  const setStatus = (offering, next) => api.patch(`/offerings/${offering._id}/status`, { status: next });

  // One offering: the server's refusal (no slots, or a schedule still uses it) is shown as it is
  async function handleToggle(offering) {
    const next = offering.status === 'published' ? 'draft' : 'published';
    setBusyId(offering._id);
    setError('');
    setOutcome(null);
    try {
      await setStatus(offering, next);
      toast.success(`${offering.course.code} ${next === 'published' ? 'published' : 'is a draft again'}`);
      await load({ quiet: true });
    } catch (err) {
      setError(`${offering.course.code}: ${err.message}`);
    } finally {
      setBusyId('');
    }
  }

  // Every draft of the term, one after the other; a refusal does not stop the rest
  async function handlePublishAll() {
    setBusyId('all');
    setError('');
    setOutcome(null);
    try {
      const { offerings: drafts } = await api.get('/course-offerings', { termId, status: 'draft' });
      const published = [];
      const failed = [];
      for (const offering of drafts) {
        try {
          await setStatus(offering, 'published');
          published.push(offering.course.code);
        } catch (err) {
          failed.push({ code: offering.course.code, message: err.message });
        }
      }
      setOutcome({ published, failed });
      await load({ quiet: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId('');
    }
  }

  const { pageRows, pagination } = usePagedRows(offerings, query.page);
  const count = `${offerings.length} ${offerings.length === 1 ? 'offering' : 'offerings'}${status ? ` (${status})` : ''}`;

  return (
    <div className="page" data-testid="offerings-page">
      <header className="page-header">
        <div>
          <h1>Course offerings</h1>
          <p data-testid="offerings-count">{loading ? 'A course given in one term, with its lecture, tutorial and lab groups.' : count}</p>
        </div>
        <div className="row">
          <Button variant="secondary" onClick={() => setDuplicating(true)} disabled={!termId || Boolean(busyId)} testId="offerings-duplicate">
            Copy from previous term
          </Button>
          <Button variant="secondary" onClick={handlePublishAll} loading={busyId === 'all'} disabled={!termId || Boolean(busyId)} testId="offerings-publish-all">
            Publish all drafts
          </Button>
          <Button onClick={() => navigate(`/admin/offerings/new${termId ? `?termId=${termId}` : ''}`)} testId="offerings-new">
            New offering
          </Button>
        </div>
      </header>

      <div className="offerings-tools">
        <TermPicker testId="offerings-term" />
        <Field
          as="select"
          label="Status"
          options={STATUS_OPTIONS}
          value={status ?? ''}
          onChange={(event) => setQuery({ status: event.target.value })}
          testId="offerings-status-filter"
        />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="offerings-error">
          {error}
        </p>
      )}

      {outcome && (
        <div className={`notice ${outcome.failed.length ? '' : 'notice-success'} offering-warnings`} role="status" data-testid="offerings-publish-outcome">
          <p data-testid="offerings-publish-summary">
            {outcome.published.length + outcome.failed.length === 0
              ? 'This term has no draft offerings to publish.'
              : `Published ${outcome.published.length} of ${outcome.published.length + outcome.failed.length} draft offerings${
                  outcome.published.length ? `: ${outcome.published.join(', ')}` : ''
                }.`}
          </p>
          {outcome.failed.length > 0 && (
            <ul>
              {outcome.failed.map((failure) => (
                <li key={failure.code} data-testid="offerings-publish-failure">
                  <span className="tabular">{failure.code}</span> stayed a draft: {failure.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <DataTable
        columns={columns(handleToggle, busyId)}
        rows={pageRows}
        rowKey="_id"
        loading={loading}
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        emptyMessage={status ? `No ${status} offerings in this term` : 'No offerings in this term yet. Create the first one with New offering.'}
        onRowClick={(offering) => navigate(`/admin/offerings/${offering._id}`, { state: { fromList: location.search } })}
        caption="Course offerings"
        testId="offerings"
      />

      <DuplicateOfferingsDialog
        open={duplicating}
        targetTermId={termId}
        onClose={() => setDuplicating(false)}
        onCopied={() => load({ quiet: true })}
      />
    </div>
  );
}
