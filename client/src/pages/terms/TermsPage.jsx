// Req 16: the administrator's academic terms. A row opens the term; New term creates one.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, DataTable, Notice, Panel } from '../../components/ui';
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

export function TermsPage() {
  const navigate = useNavigate();
  const { data: terms, loading, error } = useLoad(() => api.get('/academic-terms').then((d) => d.terms), []);

  return (
    <>
      <PageHeader
        title="Academic terms"
        subtitle="Each term sets the dates registration, advising and swaps follow."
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
          <DataTable
            label="Academic terms"
            columns={COLUMNS}
            rows={terms ?? []}
            loading={loading && !terms}
            onRowClick={(t) => navigate(`/terms/${t._id}`)}
            empty={{
              icon: 'terms',
              title: 'No terms yet',
              text: 'Create the first academic term to open registration and advising.',
              action: (
                <Button to="/admin/terms/new" variant="primary" icon="plus">
                  New term
                </Button>
              ),
            }}
          />
        </Panel>
      )}
    </>
  );
}
