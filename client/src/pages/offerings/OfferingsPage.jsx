// Reqs 23, 24, 27: the course offerings of one academic term. The term and status live in the URL.
// A row opens the offering; each row can be published or taken back to draft; "Publish all drafts"
// does every draft of the term and reports what was refused; "Copy from a previous term" is req 24.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { defaultTerm, useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, DataTable, ErrorNotice, FilterBar, FilterSelect, Notice, Pagination, Panel, SearchField, Skeleton, StatusBadge, Toolbar, useToast,
} from '../../components/ui';
import { STATUSES } from './offeringFields.js';
import { DuplicateOfferingsDialog } from './DuplicateOfferingsDialog.jsx';

export function OfferingsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { termId, status } = query;
  const { data: terms } = useTerms();
  const { data: offerings, loading, error, reload } = useLoad(
    () => (termId ? api.get('/course-offerings', { termId, status }).then((d) => d.offerings) : null),
    [termId, status]
  );
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');
  const [outcome, setOutcome] = useState(null);
  const [duplicating, setDuplicating] = useState(false);

  // A quick search over the loaded offerings (course code or name)
  const search = (query.search ?? '').toLowerCase();
  const shown = (offerings ?? []).filter(
    (o) => !search || o.course.code.toLowerCase().replace(/\s/g, '').includes(search.replace(/\s/g, '')) || o.course.name.toLowerCase().includes(search)
  );
  const paged = usePaged(shown, query.page);
  const termName = (terms ?? []).find((t) => t._id === termId)?.name ?? '—';
  const currentTerm = terms ? defaultTerm(terms) : null;
  const fallbackTermId = () => currentTerm?._id ?? '';
  const termLabel = (t) => `${t.name}${t.phase ? ` · ${t.phase}` : ''}`;

  // No (or an unknown) term in the URL: open the sensible one, without adding a history entry
  const knownTerm = terms?.some((t) => t._id === termId);
  const onCurrentTerm = !knownTerm || termId === currentTerm?._id;
  useEffect(() => {
    if (!terms || knownTerm) return;
    const fallback = defaultTerm(terms);
    if (fallback) setQuery({ termId: fallback._id }, { replace: true });
  }, [terms, knownTerm, setQuery]);

  const setStatus = (o, next) => api.patch(`/offerings/${o._id}/status`, { status: next });

  async function toggle(o) {
    const next = o.status === 'published' ? 'draft' : 'published';
    setBusyId(o._id);
    setActionError('');
    setOutcome(null);
    try {
      await setStatus(o, next);
      toast.success(`${o.course.code} ${next === 'published' ? 'published' : 'is a draft again'}`);
      reload();
    } catch (e) {
      setActionError(`${o.course.code}: ${e.message}`);
    } finally {
      setBusyId('');
    }
  }

  // Every draft of the term, one after the other; a refusal doesn't stop the rest
  async function publishAll() {
    setBusyId('all');
    setActionError('');
    setOutcome(null);
    try {
      const { offerings: drafts } = await api.get('/course-offerings', { termId, status: 'draft' });
      const published = [];
      const failed = [];
      for (const o of drafts) {
        try {
          await setStatus(o, 'published');
          published.push(o.course.code);
        } catch (e) {
          failed.push({ code: o.course.code, message: e.message });
        }
      }
      setOutcome({ published, failed });
      reload();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusyId('');
    }
  }

  const columns = [
    {
      key: 'course',
      header: 'Course',
      skeleton: 'two',
      render: (o) => (
        <span className="cell-two">
          <strong className="tabular">{o.course.code}</strong>
          <span className="cell-clamp-2">{o.course.name}</span>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} label={STATUSES[o.status]?.label} /> },
    { key: 'term', header: 'Term', render: () => termName },
    {
      key: 'publish',
      header: <span className="visually-hidden">Publishing</span>,
      align: 'end',
      skeleton: 'button',
      render: (o) => (
        // The row opens the offering: keep this button's click and keys to itself
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Button
            size="sm"
            variant={o.status === 'published' ? 'plain' : 'secondary'}
            onClick={() => toggle(o)}
            loading={busyId === o._id}
            disabled={Boolean(busyId)}
            aria-label={`${o.status === 'published' ? 'Unpublish' : 'Publish'} ${o.course.code}`}
          >
            {o.status === 'published' ? 'Unpublish' : 'Publish'}
          </Button>
        </span>
      ),
    },
  ];

  const total = offerings?.length ?? 0;
  // On first open no term is chosen yet (the terms are loading, then the default one is put in the
  // URL). That's still loading, not "no offerings": otherwise the empty state flashes first.
  const waitingForTerm = !termId && (!terms || Boolean(currentTerm));

  return (
    <>
      <PageHeader
        title="Course offerings"
        // The description never changes; the count has its own slot after it, a placeholder bar
        // while loading, so nothing is swapped out when the offerings arrive
        subtitle={
          <>
            A course given in one term, with its lecture, tutorial and lab groups ·{' '}
            {offerings && !waitingForTerm ? (
              <span className="tabular">
                {total} {total === 1 ? 'offering' : 'offerings'} in {termName}
              </span>
            ) : (
              <Skeleton width="9rem" height="0.8em" />
            )}
          </>
        }
        actions={
          <>
            {/* A semester's groups: a new tutorial or lecture group goes into every core course at once (or one is removed) */}
            <Button to={`/admin/offerings/add-group${termId ? `?termId=${termId}` : ''}`} disabled={!termId}>
              Manage groups
            </Button>
            <Button onClick={() => setDuplicating(true)} disabled={Boolean(busyId)}>
              Copy from a previous term
            </Button>
            <Button onClick={publishAll} loading={busyId === 'all'} disabled={!termId || Boolean(busyId)}>
              Publish all drafts
            </Button>
            <Button variant="primary" icon="plus" to={`/admin/offerings/new${termId ? `?termId=${termId}` : ''}`}>
              New offering
            </Button>
          </>
        }
      />

      <div className="stack">
        <ErrorNotice error={actionError || error} />
        {outcome && (
          <Notice
            tone={outcome.failed.length ? 'warning' : 'success'}
            title={
              outcome.published.length + outcome.failed.length === 0
                ? 'This term has no drafts to publish'
                : `Published ${outcome.published.length} of ${outcome.published.length + outcome.failed.length} drafts`
            }
          >
            {outcome.failed.length > 0 && (
              <ul>
                {outcome.failed.map((f) => (
                  <li key={f.code}>
                    <strong className="tabular">{f.code}</strong> stayed a draft: {f.message}
                  </li>
                ))}
              </ul>
            )}
          </Notice>
        )}

        <Panel padded={false}>
          <Toolbar>
            <SearchField value={query.search ?? ''} onChange={(v) => setQuery({ search: v })} placeholder="Search by course code or name" />
            <FilterBar
              count={offerings ? shown.length : undefined}
              noun="offerings"
              // Reset goes back to the current term (a term is always needed) and any status
              onClearAll={() => setQuery({ status: '', termId: fallbackTermId() })}
              filters={[
                // The current term is like Status's "All": not counted as a set filter (no badge, grey
                // button), but the button and its pill still name it. Another term counts as set.
                <FilterSelect
                  key="term"
                  label={onCurrentTerm && currentTerm ? `Term: ${termLabel(currentTerm)}` : 'Term'}
                  value={onCurrentTerm ? '' : termId}
                  anyLabel={currentTerm ? `Current term: ${termLabel(currentTerm)}` : 'Current term'}
                  onChange={(v) => setQuery({ termId: v || fallbackTermId() })}
                  options={(terms ?? []).filter((t) => t !== currentTerm).map((t) => ({ value: t._id, label: termLabel(t) }))}
                />,
                <FilterSelect
                  key="status"
                  label="Status"
                  value={status}
                  onChange={(v) => setQuery({ status: v })}
                  options={[
                    { value: 'draft', label: 'Draft' },
                    { value: 'published', label: 'Published' },
                  ]}
                />,
              ]}
            />
          </Toolbar>
          <DataTable
            label="Course offerings"
            columns={columns}
            rows={paged.pageRows}
            loading={waitingForTerm || (loading && !offerings)}
            onRowClick={(o) => navigate(`/admin/offerings/${o._id}`, { state: { fromList: location.search } })}
            empty={
              search || status
                ? { icon: 'search', title: 'No offerings match', text: 'Try another search or status.' }
                : {
                    icon: 'offerings',
                    title: 'No offerings in this term yet',
                    text: 'Create one, or copy the offerings of a previous term.',
                    action: (
                      <Button variant="primary" icon="plus" to={`/admin/offerings/new${termId ? `?termId=${termId}` : ''}`}>
                        New offering
                      </Button>
                    ),
                  }
            }
          />
          <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="offerings" />
        </Panel>
      </div>

      <DuplicateOfferingsDialog
        open={duplicating}
        targetTermId={termId}
        onClose={() => setDuplicating(false)}
        // Copied into another term: show that term, so the new drafts are on screen
        onCopied={(intoId) => (intoId && intoId !== termId ? setQuery({ termId: intoId }) : reload())}
      />
    </>
  );
}
