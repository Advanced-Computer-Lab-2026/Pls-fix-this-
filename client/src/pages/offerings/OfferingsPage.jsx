// Reqs 23, 24, 27: the course offerings of one academic term. The term and status live in the URL.
// A row opens the offering; each row can be published or taken back to draft; "Publish all drafts"
// does every draft of the term and reports what was refused; "Copy from a previous term" is req 24.
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, DataTable, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, StatusBadge, Toolbar, useToast,
} from '../../components/ui';
import { STATUSES, groupCountsText, groupsText } from './offeringFields.js';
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
  // A course given to several semesters has one offering per semester; the list is sorted by course
  // then semester, so they're next to each other: the first shows how many, the others sit under it
  const sameCourse = (o) => shown.filter((other) => other.course.code === o.course.code);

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
      setActionError(e.message);
    } finally {
      setBusyId('');
    }
  }

  const columns = [
    {
      key: 'course',
      header: 'Course',
      render: (o) => {
        const siblings = sameCourse(o);
        const semesterCount = new Set(siblings.flatMap((s) => s.eligibleGroups.map((g) => g.semester))).size;
        if (siblings.length > 1 && siblings[0]._id !== o._id) {
          return (
            <span className="cell-two offering-sibling">
              <strong className="tabular">↳ {o.course.code}</strong>
              <span>same course, {groupsText(o.eligibleGroups)}</span>
            </span>
          );
        }
        return (
          <span className="cell-two">
            <strong className="tabular">{o.course.code}</strong>
            <span>{o.course.name}</span>
            {siblings.length > 1 && <span className="offering-semesters-tag">{semesterCount > 1 ? `${semesterCount} semesters` : `${siblings.length} offerings`}</span>}
          </span>
        );
      },
    },
    { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} label={STATUSES[o.status]?.label} /> },
    { key: 'eligibleGroups', header: 'Eligible groups', render: (o) => groupsText(o.eligibleGroups) },
    { key: 'instructors', header: 'Instructors', render: (o) => o.instructors.map((i) => i.name).join(', ') || '—' },
    { key: 'groupCounts', header: 'Groups', render: (o) => groupCountsText(o.groupCounts) },
    {
      key: 'publish',
      header: <span className="visually-hidden">Publishing</span>,
      align: 'end',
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

  return (
    <>
      <PageHeader
        title="Course offerings"
        subtitle={offerings ? `${total} ${total === 1 ? 'offering' : 'offerings'} in this term` : 'A course given in one term, with its lecture, tutorial and lab groups.'}
        actions={
          <>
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
        {(error || actionError) && <Notice tone="danger">{actionError || error.message}</Notice>}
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
            <TermSelect terms={terms} />
            <FilterChips>
            </FilterChips>
          </Toolbar>
          <DataTable
            label="Course offerings"
            columnFilters={{
              status: (
                <FilterSelect
                  label="Status"
                  value={status}
                  onChange={(v) => setQuery({ status: v })}
                  options={[
                    { value: 'draft', label: 'Draft' },
                    { value: 'published', label: 'Published' },
                  ]}
                />
              ),
            }}
            columns={columns}
            rows={paged.pageRows}
            loading={loading && !offerings}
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
