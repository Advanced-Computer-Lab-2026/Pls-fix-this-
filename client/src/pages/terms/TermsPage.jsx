// Req 16: the administrator's academic terms. A row opens the term; New term creates one.
// The search lives in the URL (like the course catalogue), so a reload or Back keeps it. Terms are
// few and all loaded at once, so the list is narrowed here rather than by the server.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ClearFilters, DataTable, FilterChips, Notice, Panel, SearchField, Toolbar } from '../../components/ui';
import { PHASES } from './termFields.js';

const COLUMNS = [
  { key: 'name', header: 'Term', render: (t) => <strong>{t.name}</strong> },
  {
    key: 'phase',
    header: 'Phase',
    render: (t) => <Badge tone={PHASES[t.phase]?.tone}>{PHASES[t.phase]?.label ?? t.phase}</Badge>,
  },
  { key: 'startDate', header: 'Starts', render: (t) => <span className="tabular">{formatDate(t.startDate)}</span> },
  { key: 'endDate', header: 'Ends', render: (t) => <span className="tabular">{formatDate(t.endDate)}</span> },
  { key: 'registration', header: 'Registration closes', render: (t) => <span className="tabular">{formatDate(t.registrationEndDate)}</span> },
  { key: 'advising', header: 'Advising deadline', render: (t) => <span className="tabular">{formatDate(t.advisingDeadline)}</span> },
];

// A term matches when every word typed appears in its name or its phase ("fall 2026", "advising")
function matches(term, search) {
  const text = `${term.name} ${PHASES[term.phase]?.label ?? term.phase ?? ''}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => text.includes(word));
}

export function TermsPage() {
  const navigate = useNavigate();
  const [query, setQuery, clearQuery] = useQueryState();
  const search = (query.search ?? '').trim();
  const { data: terms, loading, error } = useLoad(() => api.get('/academic-terms').then((d) => d.terms), []);
  const shown = terms ? (search ? terms.filter((t) => matches(t, search)) : terms) : null;

  return (
    <>
      <PageHeader
        title="Academic terms"
        subtitle={
          shown
            ? `${shown.length} ${shown.length === 1 ? 'term' : 'terms'}${search ? ' match' : ''}`
            : 'Each term sets the dates registration, advising and swaps follow.'
        }
        actions={
          <Button to="/admin/terms/new" variant="primary" icon="plus">
            New term
          </Button>
        }
      />
      {error ? (
        <Notice tone="danger" title="Couldn’t load the terms">
          {error.message}
        </Notice>
      ) : (
        <Panel padded={false}>
          <Toolbar>
            <SearchField value={query.search ?? ''} onChange={(value) => setQuery({ search: value })} placeholder="Search by term or phase" />
            <FilterChips>
              <ClearFilters visible={Boolean(search)} onClear={() => clearQuery(['search'])} />
            </FilterChips>
          </Toolbar>
          <DataTable
            label="Academic terms"
            columns={COLUMNS}
            rows={shown ?? []}
            loading={loading && !terms}
            onRowClick={(t) => navigate(`/terms/${t._id}`)}
            empty={
              search
                ? { icon: 'search', title: 'No terms match', text: 'Try another search or clear it.' }
                : {
                    icon: 'terms',
                    title: 'No terms yet',
                    text: 'Create the first academic term to open registration and advising.',
                    action: (
                      <Button to="/admin/terms/new" variant="primary" icon="plus">
                        New term
                      </Button>
                    ),
                  }
            }
          />
        </Panel>
      )}
    </>
  );
}
