// Reqs 28-29: the schedule templates of a term: lecture groups (the shared lectures of a major and
// semester) and the tutorial groups under them (the rest of the week). A tutorial group is a
// complete timetable; once Published, normal students can be assigned to it (req 30).
// Coordinators build them; administrators read them. Term, major and semester live in the URL.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { Badge, Button, Dialog, EmptyState, FilterSelect, Notice, Panel, Skeleton, StatusBadge, Toolbar, useToast } from '../../components/ui';
import './templates.css';

export const MAJORS = ['CSEN', 'DMET'];
export const SEMESTERS = Array.from({ length: 10 }, (_, i) => i + 1);

export function TemplatesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useSession();
  const canEdit = user.role === 'coordinator';
  const [query, setQuery] = useQueryState();
  const { termId, major, semester } = query;
  const { data: terms } = useTerms();
  const { data, loading, error, reload } = useLoad(
    () => (termId ? api.get('/lecture-groups', { termId, major, semester }) : null),
    [termId, major, semester]
  );
  const [viewing, setViewing] = useState(null); // { lectureGroup, tutorialGroup }
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const qs = new URLSearchParams(Object.fromEntries(Object.entries({ termId, major, semester }).filter(([, v]) => v))).toString();

  async function setStatus(tg, status) {
    setBusy(tg.tutorialGroupId);
    setActionError('');
    try {
      await api.patch(`/tutorial-groups/${tg.tutorialGroupId}`, { status });
      toast.success(`${tg.group} ${status === 'Published' ? 'published' : 'is a draft again'}`);
      reload();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy('');
    }
  }

  const groups = data?.lectureGroups ?? [];

  return (
    <>
      <PageHeader
        title="Schedule templates"
        subtitle="Lecture groups and the tutorial groups under them. Published groups can take students."
        actions={
          canEdit && (
            <>
              <Button to={`/templates/assign${termId ? `?termId=${termId}` : ''}`} icon="assign">
                Assign students
              </Button>
              <Button variant="primary" icon="plus" to={`/templates/lecture-groups/new?${qs}`} disabled={!termId}>
                New lecture group
              </Button>
            </>
          )
        }
      />
      <div className="stack">
        {(error || actionError) && <Notice tone="danger">{actionError || error.message}</Notice>}
        <Panel padded={false}>
          <Toolbar>
            <TermSelect terms={terms} />
            <FilterSelect label="Major" value={major} onChange={(v) => setQuery({ major: v })} options={MAJORS.map((m) => ({ value: m, label: m }))} />
            <FilterSelect label="Semester" value={semester} onChange={(v) => setQuery({ semester: v })} options={SEMESTERS.map((n) => ({ value: n, label: `Semester ${n}` }))} />
          </Toolbar>
          {loading && !data ? (
            <div className="panel-body">
              <Skeleton width="60%" />
            </div>
          ) : groups.length === 0 ? (
            <EmptyState
              icon="templates"
              title="No templates here yet"
              action={
                canEdit &&
                termId && (
                  <Button variant="primary" icon="plus" to={`/templates/lecture-groups/new?${qs}`}>
                    New lecture group
                  </Button>
                )
              }
            >
              A lecture group holds the shared lectures of one major and semester.
            </EmptyState>
          ) : null}
        </Panel>

        {groups.map((lg) => (
          <Panel
            key={lg.lectureGroupId}
            padded={false}
            title={`Lecture group ${lg.lectureGroupNum} · ${lg.major} semester ${lg.semester}`}
            description={`${new Set(lg.slots.map((s) => s.courseCode)).size} courses · ${lg.tutorialGroups.length} tutorial group${lg.tutorialGroups.length === 1 ? '' : 's'}`}
            actions={
              canEdit && (
                <>
                  <Button size="sm" icon="edit" to={`/templates/lecture-groups/${lg.lectureGroupId}?termId=${termId}`}>
                    Edit
                  </Button>
                  <Button size="sm" icon="plus" to={`/templates/lecture-groups/${lg.lectureGroupId}/tutorial-groups/new?termId=${termId}`}>
                    Tutorial group
                  </Button>
                </>
              )
            }
          >
            <div className="template-lectures">
              {[...new Set(lg.slots.map((s) => s.courseCode))].map((code) => (
                <Badge key={code}>{code}</Badge>
              ))}
            </div>
            {lg.tutorialGroups.length === 0 ? (
              <p className="panel-body text-callout text-secondary">No tutorial groups yet.</p>
            ) : (
              <ul className="template-groups">
                {lg.tutorialGroups.map((tg) => (
                  <li key={tg.tutorialGroupId} className="template-group">
                    <button type="button" className="template-group-open" onClick={() => setViewing({ lectureGroup: lg, tutorialGroup: tg })}>
                      <strong>{tg.group}</strong>
                      <span className="text-footnote text-secondary">
                        {tg.slots.length} tutorials & labs · {tg.studentCount} student{tg.studentCount === 1 ? '' : 's'}
                      </span>
                    </button>
                    <span className="inline nowrap">
                      <StatusBadge status={tg.status} />
                      {canEdit && (
                        <>
                          <Button
                            size="sm"
                            variant="plain"
                            loading={busy === tg.tutorialGroupId}
                            onClick={() => setStatus(tg, tg.status === 'Published' ? 'Draft' : 'Published')}
                          >
                            {tg.status === 'Published' ? 'Unpublish' : 'Publish'}
                          </Button>
                          <Button size="sm" variant="plain" icon="edit" iconOnly label={`Edit ${tg.group}`} onClick={() => navigate(`/templates/tutorial-groups/${tg.tutorialGroupId}?termId=${termId}`)} />
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
      </div>

      {viewing && (
        <Dialog
          open
          wide
          title={`${viewing.tutorialGroup.group} · ${viewing.lectureGroup.major} semester ${viewing.lectureGroup.semester}`}
          description={`${viewing.tutorialGroup.status} · ${viewing.tutorialGroup.studentCount} students`}
          onClose={() => setViewing(null)}
          cancelLabel="Close"
        >
          <WeeklySchedule slots={[...viewing.lectureGroup.slots, ...viewing.tutorialGroup.slots]} />
        </Dialog>
      )}
    </>
  );
}
