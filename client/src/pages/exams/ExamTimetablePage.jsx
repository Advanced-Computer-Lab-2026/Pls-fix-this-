// A student's exam timetable for a term: the published midterms and finals, with every clash
// arrangement applied (back-to-back, alternate midterm, make-up final). Students open their own
// (/my-exams); advisors and staff open a student's (/exam-timetable/:studentId). Also as a PDF.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Badge, Button, DataTable, EmptyState, Notice, Panel, Toolbar, useToast } from '../../components/ui';
import { ARRANGEMENT, examTime, formatDay } from './examFormat.js';
import './exams.css';

export function ExamTimetablePage() {
  const { studentId } = useParams();
  const { user } = useSession();
  // The administrator builds the schedule but doesn't handle clash cases. Staff come from Student clashes.
  const isAdmin = user?.role === 'administrator';
  const isStaff = isAdmin || user?.role === 'coordinator';
  const toast = useToast();
  const { data: terms } = useTerms();
  const [query] = useQueryState();
  const termId = query.termId;
  const params = { termId, ...(studentId && { studentId }) };
  const { data, error, loading } = useLoad(() => (termId ? api.get('/exams/timetable', params).then((r) => r.data) : null), [termId, studentId]);
  const [downloading, setDownloading] = useState(false);

  async function download() {
    setDownloading(true);
    try {
      await api.download('/exams/timetable/pdf', 'exam-timetable.pdf', params);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDownloading(false);
    }
  }

  const caseLink = (row) => (row.caseId && !isAdmin ? <Link to={`/exam-clashes/${row.caseId}`}>{row.note}</Link> : row.note);
  const columns = [
    { key: 'date', header: 'Day', render: (r) => <strong>{formatDay(r.date, true)}</strong> },
    { key: 'time', header: 'Time', render: (r) => examTime(r) || <span className="text-secondary">Set with its final</span> },
    { key: 'course', header: 'Course', render: (r) => <span className="cell-two"><strong>{r.courseCode}</strong><span className="text-secondary">{r.courseName}</span></span> },
    { key: 'label', header: 'Exam', render: (r) => r.label },
    { key: 'arrangement', header: 'Arrangement', wrap: true, render: (r) => (
      r.arrangement || r.note ? (
        <span className="cell-two">
          {r.arrangement && <Badge tone={ARRANGEMENT[r.arrangement].tone}>{ARRANGEMENT[r.arrangement].label}</Badge>}
          {r.note && <span className="text-footnote">{caseLink(r)}</span>}
        </span>
      ) : '—'
    ) },
  ];

  const title = studentId ? (data ? `Exam timetable: ${data.student.fullName}` : 'Exam timetable') : 'My exams';
  return (
    <>
      <PageHeader
        title={title}
        subtitle={studentId && data ? data.student.studentId : 'Your midterms and finals, with any clash arrangement.'}
        back={studentId ? (isStaff ? { to: termId ? `/exam-student-clashes?termId=${termId}` : '/exam-student-clashes', label: 'Student clashes' } : { to: '/exam-clashes', label: 'Exam clashes' }) : undefined}
        actions={data?.rows.length > 0 && <Button icon="download" onClick={download} loading={downloading}>Download PDF</Button>}
      />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      {error && <Notice tone="danger">{error.message}</Notice>}
      {data?.openClashes > 0 && (
        <Notice tone="danger" title={`${data.openClashes} exam clash${data.openClashes === 1 ? '' : 'es'} to solve`} action={<Button size="sm" to="/exam-clashes">Choose now</Button>}>
          Two exams are at the same time. Choose to sit them back-to-back or take the alternative before the deadline.
        </Notice>
      )}
      {data && !data.rows.length ? (
        <Panel>
          <EmptyState icon="terms" title="No exams published yet">
            The midterms and finals show here once the exam schedule of this term is published.
          </EmptyState>
        </Panel>
      ) : (
        <DataTable label="Exam timetable" columns={columns} rows={data?.rows ?? []} loading={loading && !data} rowKey={(r) => `${r.id}-${r.kind}`} />
      )}
    </>
  );
}
