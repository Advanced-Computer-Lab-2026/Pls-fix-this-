// A student's exam timetable for a term: the published midterms and finals, with every clash
// arrangement applied (back-to-back, alternate midterm, make-up final), on the same calendar as the
// Exam clashes page. Students open their own
// (/my-exams); the administrator opens a student's (/exam-timetable/:studentId). Also as a PDF.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { Badge, Button, EmptyState, Notice, Panel, Skeleton, Toolbar, useToast } from '../../components/ui';
import { ClashCalendar } from './ClashCalendar.jsx';
import { ARRANGEMENT, examTime, formatDay } from './examFormat.js';
import './exams.css';

export function ExamTimetablePage() {
  const { studentId } = useParams();
  const { user } = useSession();
  // The administrator builds the schedule but doesn't handle clash cases; they come from Student clashes.
  const isAdmin = user?.role === 'administrator';
  const toast = useToast();
  const { data: terms } = useTerms();
  const [query, setQuery] = useQueryState();
  const termId = query.termId;
  const params = { termId, ...(studentId && { studentId }) };
  const { data, error, loading } = useLoad(() => (termId ? api.get('/exams/timetable', params).then((r) => r.data) : null), [termId, studentId]);
  const clashes = useLoad(() => (termId ? api.get('/exams/clashes', { termId }).then((r) => r.data) : null), [termId]);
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

  const firstOpenClashId = data?.rows.find((r) => r.arrangement === 'clash')?.caseId;
  // The administrator's list holds every student's clashes
  const cases = (clashes.data ?? []).filter((c) => c.exams.length > 0 && c.student.id === data?.student.id);
  const arranged = (data?.rows ?? []).filter((r) => r.arrangement && r.arrangement !== 'clash');
  const ready = data && data.term.id === termId && (clashes.data || clashes.error) && !clashes.loading;

  const title = studentId ? (data ? `Exam timetable: ${data.student.fullName}` : 'Exam timetable') : 'My exams';
  return (
    <div className="clash-page">
      <PageHeader
        title={title}
        subtitle={studentId && data ? data.student.studentId : 'Your midterms and finals, with any clash arrangement.'}
        back={studentId ? { to: termId ? `/exam-student-clashes?termId=${termId}` : '/exam-student-clashes', label: 'Student clashes' } : undefined}
        actions={data?.rows.length > 0 && <Button icon="download" onClick={download} loading={downloading}>Download PDF</Button>}
      />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      {(error || clashes.error) && <Notice tone="danger">{(error ?? clashes.error).message}</Notice>}
      {termId && !error && !ready && <Skeleton width="100%" height="24rem" />}
      {data?.openClashes > 0 && (
        <Notice tone="danger" title={`${data.openClashes} exam clash${data.openClashes === 1 ? '' : 'es'} to solve`} action={<Button size="sm" to={firstOpenClashId ? `/exam-clashes?clash=${firstOpenClashId}` : '/exam-clashes'}>Choose now</Button>}>
          Two exams are at the same time. Choose to sit them back-to-back or take the alternative before the deadline.
        </Notice>
      )}
      {ready && !data.rows.length && (
        <Panel>
          <EmptyState icon="terms" title="No exams published yet">
            The midterms and finals show here once the exam schedule of this term is published.
          </EmptyState>
        </Panel>
      )}
      {ready && data.rows.length > 0 && (
        <ClashCalendar
          key={`${data.student.id}-${termId}`}
          rows={data.rows}
          cases={cases}
          today={data.today}
          view={query.view === 'week' ? 'week' : 'month'}
          onView={(view) => setQuery({ view: view === 'week' ? 'week' : '' })}
        />
      )}
      {ready && arranged.length > 0 && (
        <Panel title="Arranged exams">
          <ul className="exam-arranged">
            {arranged.map((r) => (
              <li key={`${r.id}-${r.kind}`}>
                <strong>{r.courseCode}</strong>
                <Badge tone={ARRANGEMENT[r.arrangement].tone}>{ARRANGEMENT[r.arrangement].label}</Badge>
                <span>{formatDay(r.date, true)}{r.startTime && !['pending', 'back_to_back'].includes(r.arrangement) ? `, ${examTime(r)}` : ''}</span>
                {r.note && !isAdmin && <span className="text-callout text-secondary">{r.note}</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
