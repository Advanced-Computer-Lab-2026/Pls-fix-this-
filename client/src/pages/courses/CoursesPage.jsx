// Req 19: the course catalogue, searchable and filterable. Search, filters and page live in the
// URL, so a reload, a shared link or Back returns to the same results. A row opens the course.
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad, usePaged } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ClearFilters, DataTable, FilterChips, FilterSelect, Notice, Pagination, Panel, SearchField, Toolbar,
} from '../../components/ui';
import { COURSE_TYPES, MAJORS, SEASONS, majorsText, typeLabel } from './courseFields.js';

const FILTER_KEYS = ['courseType', 'major', 'offeringSeason'];

const COLUMNS = [
  {
    key: 'code',
    header: 'Course',
    render: (c) => (
      <span className="cell-two">
        <strong className="tabular nowrap">{c.code}</strong>
        <span>{c.name}</span>
      </span>
    ),
  },
  { key: 'courseType', header: 'Type', render: (c) => <Badge tone={c.courseType === 'core' ? 'accent' : 'neutral'}>{typeLabel(c.courseType)}</Badge> },
  { key: 'majors', header: 'Majors', render: (c) => majorsText(c.recommendedFor) },
  { key: 'offeringSeasons', header: 'Offered in', render: (c) => c.offeringSeasons.join(', ') || '—' },
  { key: 'creditHours', header: 'Credit hours', align: 'end' },
];

export function CoursesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const criteria = { search: query.search, ...Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k]])) };
  const key = JSON.stringify(criteria);
  const { data: courses, loading, error } = useLoad(() => api.get('/courses', criteria).then((d) => d.courses), [key]);
  const paged = usePaged(courses ?? [], query.page);
  const narrowed = Boolean(query.search) || FILTER_KEYS.some((k) => query[k]);

  return (
    <>
      <PageHeader
        title="Course catalogue"
        subtitle={courses ? `${courses.length} ${courses.length === 1 ? 'course' : 'courses'}${narrowed ? ' match' : ''}` : 'Every course the faculty teaches.'}
        actions={
          <>
            <Button to="/admin/courses/import" icon="upload">
              Import CSV
            </Button>
            <Button to="/admin/courses/new" variant="primary" icon="plus">
              New course
            </Button>
          </>
        }
      />
      {error && (
        <Notice tone="danger" title="Couldn’t load the catalogue">
          {error.message}
        </Notice>
      )}
      <Panel padded={false}>
        <Toolbar>
          <SearchField value={query.search ?? ''} onChange={(search) => setQuery({ search })} placeholder="Search by code or name" />
          <FilterChips>
            <ClearFilters visible={narrowed} onClear={() => clearQuery([...FILTER_KEYS, 'search'])} />
          </FilterChips>
        </Toolbar>
        <DataTable
          label="Courses"
          columnFilters={{
            courseType: (
              <FilterSelect label="Type" value={query.courseType} onChange={(v) => setQuery({ courseType: v })} options={COURSE_TYPES} />
            ),
            majors: (
              <FilterSelect label="Major" value={query.major} onChange={(v) => setQuery({ major: v })} options={MAJORS.map((m) => ({ value: m, label: m }))} />
            ),
            offeringSeasons: (
              <FilterSelect label="Offered in" value={query.offeringSeason} onChange={(v) => setQuery({ offeringSeason: v })} options={SEASONS.map((s) => ({ value: s, label: s }))} />
            ),
          }}
          columns={COLUMNS}
          rows={paged.pageRows}
          loading={loading && !courses}
          onRowClick={(c) => navigate(`/admin/courses/${c._id}`, { state: { fromList: location.search } })}
          empty={
            narrowed
              ? { icon: 'search', title: 'No courses match', text: 'Try another search or clear the filters.' }
              : { icon: 'courses', title: 'The catalogue is empty', text: 'Add a course or import a CSV file.' }
          }
        />
        <Pagination {...paged} onPage={(page) => setQuery({ page })} noun="courses" />
      </Panel>
    </>
  );
}
