// Req 19: the course catalogue, searchable and filterable. Search and filters live in the URL, so
// a reload, a shared link or the Back button returns to the same results. A row opens the course.
// The list is shown 10 courses to a page; the page is in the URL too.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { usePagedRows } from '../../hooks/usePagedRows.js';
import { Button, DataTable, FilterPanel, SearchBar } from '../../components/ui';
import { COURSE_TYPES, MAJORS, SEASONS, majorsText, typeLabel } from './courseFields.js';
import './courses.css';

const FILTER_KEYS = ['courseType', 'major', 'offeringSeason'];
const FILTERS = [
  { key: 'courseType', label: 'Type', options: COURSE_TYPES },
  { key: 'major', label: 'Major', options: MAJORS.map((major) => ({ value: major, label: major })) },
  { key: 'offeringSeason', label: 'Offered in', options: SEASONS.map((season) => ({ value: season, label: season })) },
];

const COLUMNS = [
  { key: 'code', header: 'Code', nowrap: true, render: (course) => <span className="tabular course-code">{course.code}</span> },
  { key: 'name', header: 'Name' },
  { key: 'creditHours', header: 'Credit hours', numeric: true },
  { key: 'courseType', header: 'Type', render: (course) => typeLabel(course.courseType) },
  { key: 'majors', header: 'Majors', render: (course) => majorsText(course.recommendedFor) },
  { key: 'offeringSeasons', header: 'Seasons', render: (course) => course.offeringSeasons.join(', ') || '—' },
];

export function CoursesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery, clearQuery] = useQueryState();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  // Reload whenever the search or a filter changes (not the page: every match is loaded already);
  // only the newest request may update the table
  const criteria = new URLSearchParams(location.search);
  criteria.delete('page');
  const search = criteria.toString();
  useEffect(() => {
    const id = ++requestId.current;
    const params = Object.fromEntries(new URLSearchParams(search));
    setLoading(true);
    setError('');
    api
      .get('/courses', { search: params.search, ...Object.fromEntries(FILTER_KEYS.map((key) => [key, params[key]])) })
      .then((data) => id === requestId.current && setCourses(data.courses))
      .catch((err) => {
        if (id !== requestId.current) return;
        setCourses([]);
        setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [search]);

  const { pageRows, pagination } = usePagedRows(courses, query.page);
  const hasCriteria = Boolean(query.search) || FILTER_KEYS.some((key) => query[key]);
  const count = `${courses.length} ${courses.length === 1 ? 'course' : 'courses'}${hasCriteria ? ' match' : ''}`;

  return (
    <div className="page" data-testid="courses-page">
      <header className="page-header">
        <div>
          <h1>Course catalogue</h1>
          <p data-testid="courses-count">{loading ? 'Loading the catalogue…' : count}</p>
        </div>
        <div className="row">
          <Button variant="secondary" onClick={() => navigate('/admin/courses/import')} testId="courses-import">
            Import CSV
          </Button>
          <Button onClick={() => navigate('/admin/courses/new')} testId="courses-new">
            New course
          </Button>
        </div>
      </header>

      <div className="list-tools">
        <SearchBar
          value={query.search ?? ''}
          onChange={(value) => setQuery({ search: value })}
          placeholder="Search by code or name"
          label="Search courses"
          testId="courses-search"
        />
        <FilterPanel
          definitions={FILTERS}
          values={Object.fromEntries(FILTER_KEYS.map((key) => [key, query[key] ?? '']))}
          onChange={(key, value) => setQuery({ [key]: value })}
          onClearAll={() => clearQuery([...FILTER_KEYS, 'search'])}
          testId="courses-filters"
        />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="courses-error">
          {error}
        </p>
      )}

      <DataTable
        columns={COLUMNS}
        rows={pageRows}
        rowKey="_id"
        loading={loading}
        pagination={pagination}
        onPageChange={(page) => setQuery({ page })}
        emptyMessage={hasCriteria ? 'No courses match' : 'The catalogue is empty. Add a course or import a CSV file.'}
        onRowClick={(course) => navigate(`/admin/courses/${course._id}`, { state: { fromList: location.search } })}
        caption="Course catalogue"
        testId="courses"
      />
    </div>
  );
}
