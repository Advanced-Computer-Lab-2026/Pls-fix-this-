// Req 32: the student's registered courses and their total credit hours. A row opens the course.
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { DataTable, EmptyState, Notice, Panel } from '../../components/ui';

const COLUMNS = [
  { key: 'code', header: 'Code', width: '8rem', render: (c) => <strong className="tabular">{c.code}</strong> },
  { key: 'name', header: 'Course' },
  { key: 'creditHours', header: 'Credit hours', align: 'end' },
];

export function MyCoursesPage() {
  const navigate = useNavigate();
  const { data, error, loading } = useLoad(() => api.get('/schedules/me/courses'), []);

  if (error?.status === 404) {
    return (
      <>
        <PageHeader title="My courses" />
        <Panel>
          <EmptyState icon="courses" title="No courses yet">
            Your courses show here once your schedule is ready.
          </EmptyState>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="My courses"
        subtitle={data && `${data.courses.length} courses · ${data.totalCreditHours} credit hours`}
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      <Panel padded={false}>
        <DataTable
          label="My courses"
          columns={COLUMNS}
          rows={data?.courses ?? []}
          rowKey={(c) => c.code}
          loading={loading && !data}
          onRowClick={(c) => navigate(`/schedule/courses/${encodeURIComponent(c.code)}`)}
          empty={{ icon: 'courses', title: 'No courses in your schedule' }}
        />
        {data && data.courses.length > 0 && (
          <div className="pagination">
            <span className="text-footnote text-secondary">Total</span>
            <strong className="tabular">{data.totalCreditHours} credit hours</strong>
          </div>
        )}
      </Panel>
    </>
  );
}
