// Sprint 3: the coordinator's sick leaves. The list (waiting for cover first), filing one for an advisor
// who cannot, and one leave: split the students into groups, offer each group to one or more available
// advisors (the first to accept covers it), follow the offers, end the leave early or extend it.
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDate, timeAgo } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Badge, Button, ConfirmDialog, DataTable, DescriptionList, Dialog, Field, FilterSelect, Input, Notice, Panel, PersonCell, Select,
  Skeleton, TextArea, useToast,
} from '../../components/ui';
import { HandoverReport } from './HandoverReport.jsx';
import { AdvisorLoad, everyoneAsked, LeaveTimeline, SuggestedSplit } from './LeaveParts.jsx';
import { LEAVE_STATUS } from './SickLeavePage.jsx';
import './leaves.css';

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const OFFER = { pending: 'warning', accepted: 'success', declined: 'neutral', closed: 'neutral' };

// --- The list --------------------------------------------------------------------------------------------

export function AdvisorLeavesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
  const { data, error, loading, reload } = useLoad(() => api.get('/advisor-leaves', { status: query.status }).then((d) => d.leaves), [query.status]);
  const [filing, setFiling] = useState(false);

  const columns = [
    { key: 'advisor', header: 'Advisor', render: (l) => <PersonCell name={l.advisor.fullName} detail={l.advisor.gucEmail} /> },
    { key: 'status', header: 'Status', render: (l) => <Badge tone={LEAVE_STATUS[l.status].tone}>{LEAVE_STATUS[l.status].label}</Badge> },
    { key: 'students', header: 'Students covered', render: (l) => coveredText(l) },
    { key: 'expectedReturn', header: 'Back on', render: (l) => <span className="nowrap">{formatDate(l.endedAt ?? l.expectedReturn)}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Advisor leaves"
        subtitle="Advisors on sick leave, and who covers their advising students."
        actions={<Button icon="plus" onClick={() => setFiling(true)}>File for an advisor</Button>}
      />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!query.status && <LeaveTimeline leaves={data} />}
      <Panel padded={false}>
        <DataTable
          label="Advisor leaves"
          columnFilters={{
            status: (
              <FilterSelect
                label="Status"
                value={query.status}
                onChange={(v) => setQuery({ status: v })}
                options={Object.entries(LEAVE_STATUS).map(([value, s]) => ({ value, label: s.label }))}
              />
            ),
          }}
          columns={columns}
          rows={data ?? []}
          rowKey={(l) => l.id}
          loading={loading && !data}
          onRowClick={(l) => navigate(`/advisor-leaves/${l.id}`)}
          empty={{ icon: 'advisors', title: query.status ? 'No leaves with this status' : 'No advisor is on sick leave' }}
        />
      </Panel>
      {filing && (
        <FileForAdvisorDialog
          onClose={() => setFiling(false)}
          onFiled={(leave) => {
            setFiling(false);
            toast.success(`${leave.advisor.fullName}'s sick leave is filed. Choose who covers their students.`);
            reload();
            navigate(`/advisor-leaves/${leave.id}`);
          }}
        />
      )}
    </>
  );
}

function coveredText(leave) {
  const total = leave.groups.reduce((n, g) => n + g.students.length, 0);
  const covered = leave.groups.filter((g) => g.coverAdvisor).reduce((n, g) => n + g.students.length, 0);
  return total ? `${covered} of ${total}` : '—';
}

function FileForAdvisorDialog({ onClose, onFiled }) {
  const { data: advisors } = useLoad(() => api.get('/advisors').then((d) => d.data), []);
  const [form, setForm] = useState({ advisorId: '', expectedReturn: '', reason: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    setSaving(true);
    setError('');
    try {
      const { leave } = await api.post('/advisor-leaves', form);
      onFiled(leave);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }
  return (
    <Dialog open title="File a sick leave" description="For an advisor who cannot file it themselves." onClose={onClose} submitLabel="File sick leave" onSubmit={submit} submitting={saving} submitDisabled={!form.advisorId || !form.expectedReturn}>
      <div className="stack-sm">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="Advisor">
          <Select value={form.advisorId} onChange={(e) => setForm((f) => ({ ...f, advisorId: e.target.value }))}>
            <option value="">Choose an advisor…</option>
            {(advisors ?? []).filter((a) => a.accountStatus === 'active').map((a) => (
              <option key={a.id} value={a.id}>
                {a.fullName} ({a.assignedStudentCount} students)
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Expected return date">
          <Input type="date" min={tomorrow()} value={form.expectedReturn} onChange={(e) => setForm((f) => ({ ...f, expectedReturn: e.target.value }))} />
        </Field>
        <Field label="Reason" optional>
          <TextArea rows={2} maxLength={300} value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
        </Field>
      </div>
    </Dialog>
  );
}

// --- One leave -------------------------------------------------------------------------------------------

export function AdvisorLeavePage() {
  const { id } = useParams();
  const toast = useToast();
  const { data: leave, error, reload } = useLoad(() => api.get(`/advisor-leaves/${id}`).then((d) => d.leave), [id]);
  const { data: report } = useLoad(() => api.get(`/advisor-leaves/${id}/report`).then((d) => d.report), [id, leave?.groups?.length]);
  const [action, setAction] = useState(null); // 'end' | 'extend'
  const [regroup, setRegroup] = useState(false); // everyone was asked: the groups open again on request
  const back = { to: '/advisor-leaves', label: 'Advisor leaves' };

  if (error) {
    return (
      <>
        <PageHeader title="Sick leave" back={back} />
        <Notice tone="danger">{error.message}</Notice>
      </>
    );
  }
  if (!leave) {
    return (
      <>
        <PageHeader title="Sick leave" back={back} />
        <Skeleton width="100%" height="12rem" />
      </>
    );
  }
  const open = leave.status !== 'ended';
  const waitingForAnswers = open && everyoneAsked(leave);

  return (
    <>
      <PageHeader
        title={`${leave.advisor.fullName}'s sick leave`}
        subtitle={leave.advisor.gucEmail}
        back={back}
        actions={
          open && (
            <span className="inline">
              <Button onClick={() => setAction('extend')}>Change return date</Button>
              <Button variant="secondary" onClick={() => setAction('end')}>End leave now</Button>
            </span>
          )
        }
      />
      <div className="stack">
        <Panel title="Leave" actions={<Badge tone={LEAVE_STATUS[leave.status].tone}>{LEAVE_STATUS[leave.status].label}</Badge>}>
          <DescriptionList
            columns={4}
            items={[
              { label: 'Since', value: formatDate(leave.startDate) },
              { label: leave.endedAt ? 'Ended' : 'Expected back', value: formatDate(leave.endedAt ?? leave.expectedReturn) },
              { label: 'Filed by', value: leave.filedBy?.fullName ?? '—' },
              { label: 'Reason', value: leave.reason || '—' },
            ]}
          />
        </Panel>

        {leave.groups.length > 0 && (
          <Panel
            title="Cover"
            description="Each group goes to the first advisor who accepts it."
            actions={waitingForAnswers && !regroup && <Button size="sm" onClick={() => setRegroup(true)}>Change the groups</Button>}
          >
            <div className="leave-groups">
              {leave.groups.map((g, i) => (
                <div key={g.id} className={`leave-group${g.coverAdvisor ? ' is-covered' : ''}`}>
                  <div className="leave-group-head">
                    <strong>
                      Group {i + 1} · {g.students.length} student{g.students.length === 1 ? '' : 's'}
                    </strong>
                    <GroupBadge group={g} ended={!open} />
                  </div>
                  <span className="text-callout">{g.students.map((s) => `${s.fullName} (${s.studentId})`).join(', ')}</span>
                  <ul className="leave-offers" aria-label="Offers">
                    {g.offers.map((o) => (
                      <li key={o.advisor.id}>
                        <Badge tone={OFFER[o.status]}>
                          {o.advisor.fullName}: {o.status === 'pending' && open ? `asked ${timeAgo(o.offeredAt)}, no answer yet` : o.status}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Panel>
        )}

        {open && leave.studentsWaiting.length > 0 && (regroup || !waitingForAnswers) && (
          <GroupsEditor leave={leave} onSaved={() => { toast.success('Cover offered. The advisors were notified.'); setRegroup(false); reload(); }} />
        )}

        <Panel title="Where each student stands" description="The same report the covering advisor receives.">
          {report ? <HandoverReport report={report} empty="This advisor has no advising students." /> : <Skeleton width="100%" height="6rem" />}
        </Panel>
      </div>

      {action === 'end' && (
        <ConfirmDialog
          open
          title="End this sick leave now?"
          message="The covered students go back to their advisor at once, and everyone is notified."
          confirmLabel="End leave"
          onCancel={() => setAction(null)}
          onConfirm={async () => {
            await api.patch(`/advisor-leaves/${id}/end`);
            setAction(null);
            toast.success('Leave ended. The students are back with their advisor.');
            reload();
          }}
        />
      )}
      {action === 'extend' && <ExtendDialog leave={leave} onClose={() => setAction(null)} onSaved={() => { setAction(null); toast.success('Return date changed. The covers and students were told.'); reload(); }} />}
    </>
  );
}

// One group's state: covered, waiting for an answer, or declined by every advisor asked
function GroupBadge({ group, ended }) {
  if (group.coverAdvisor) return <Badge tone="success">Covered by {group.coverAdvisor.fullName}</Badge>;
  if (ended) return <Badge>Not covered</Badge>;
  if (group.offers.some((o) => o.status === 'pending')) return <Badge tone="warning">Waiting for an answer</Badge>;
  return <Badge tone="danger">Declined, ask someone else</Badge>;
}

function ExtendDialog({ leave, onClose, onSaved }) {
  const [date, setDate] = useState(String(leave.expectedReturn).slice(0, 10));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open
      title="Change the return date"
      onClose={onClose}
      submitLabel="Save date"
      submitting={saving}
      onSubmit={async () => {
        setSaving(true);
        setError('');
        try {
          await api.patch(`/advisor-leaves/${leave.id}/extend`, { expectedReturn: date });
          onSaved();
        } catch (err) {
          setError(err.message);
          setSaving(false);
        }
      }}
    >
      <div className="stack-sm">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="Expected return date">
          <Input type="date" min={tomorrow()} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

// The students waiting for cover, split into groups (all in one by default); each group offered to
// one or more available advisors, shown with how many students they already have. Students start in
// no group: select a group, then click students (or Select all) to put them in it; the x removes a
// group (its students go back to no group). Every student must be in a group before sending.
function GroupsEditor({ leave, onSaved }) {
  const { data: advisors } = useLoad(() => api.get(`/advisor-leaves/${leave.id}/available-advisors`).then((d) => d.advisors), [leave.id]);
  const { data: suggested } = useLoad(() => api.get(`/advisor-leaves/${leave.id}/suggested-groups`).then((d) => d.groups), [leave.id]);
  const [count, setCount] = useState(1);
  const [active, setActive] = useState(0); // the selected group: clicking a student moves them into it
  const [groupOf, setGroupOf] = useState({}); // studentId -> group index (missing: in no group yet)
  const [candidates, setCandidates] = useState([[]]); // group index -> advisor ids
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const students = leave.studentsWaiting;
  const groupIndex = (id) => groupOf[id] ?? null;
  const unplaced = students.filter((s) => groupIndex(s.id) === null);

  const groups = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        students: students.filter((s) => groupOf[s.id] === i).map((s) => s.id),
        candidates: candidates[i] ?? [],
      })),
    [count, groupOf, candidates, students]
  );
  const ready = unplaced.length === 0 && groups.every((g) => g.students.length && g.candidates.length);
  const toggleCandidate = (i, advisorId) =>
    setCandidates((c) => c.map((list, k) => (k !== i ? list : list.includes(advisorId) ? list.filter((x) => x !== advisorId) : [...list, advisorId])));

  // Fills the groups with the suggested split; everything can still be changed before sending
  function fillSuggested() {
    setCount(suggested.length);
    setGroupOf(Object.fromEntries(suggested.flatMap((g, i) => g.students.map((id) => [id, i]))));
    setCandidates(suggested.map((g) => g.candidates));
    setActive(0);
  }
  function addGroup() {
    setCandidates((c) => [...c, []]);
    setActive(count);
    setCount((n) => n + 1);
  }
  // Removes group i: its students go back to no group, later groups move up one
  function removeGroup(i) {
    setGroupOf((g) => Object.fromEntries(Object.entries(g).filter(([, k]) => k !== i).map(([id, k]) => [id, k > i ? k - 1 : k])));
    setCandidates((c) => c.filter((_, k) => k !== i));
    setActive((a) => (a === i ? 0 : a > i ? a - 1 : a));
    setCount((n) => n - 1);
  }
  // A student clicked while group `active` is selected moves into it; clicking one already in it
  // takes them out (back to no group)
  function pickStudent(id) {
    setGroupOf((g) => {
      const next = { ...g };
      if (next[id] === active) delete next[id];
      else next[id] = active;
      return next;
    });
  }
  // Select all: every student in no group yet joins group i. Clear: group i's students leave it
  const selectAll = (i) => setGroupOf((g) => ({ ...g, ...Object.fromEntries(unplaced.map((s) => [s.id, i])) }));
  const clearGroup = (i) => setGroupOf((g) => Object.fromEntries(Object.entries(g).filter(([, k]) => k !== i)));

  async function save() {
    setSaving(true);
    setError('');
    try {
      await api.put(`/advisor-leaves/${leave.id}/groups`, { groups });
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      title="Arrange cover"
      description={`${students.length} student${students.length === 1 ? '' : 's'} waiting. Offer them to one or more advisors; add groups to split them.`}
      actions={<Button size="sm" icon="plus" onClick={addGroup}>Add a group</Button>}
    >
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {/* Only to start from: gone once the coordinator has placed a student */}
        {unplaced.length === students.length && <SuggestedSplit groups={suggested} advisors={advisors} onUse={fillSuggested} />}
        <p className="text-footnote text-secondary">
          {count > 1 ? 'Select a group, then click' : 'Click'} students to put them in {count > 1 ? 'it' : 'the group'}, or use Select all; click a student again to take them out.{' '}
          {unplaced.length > 0 ? (
            <strong>{unplaced.length} student{unplaced.length === 1 ? ' is' : 's are'} not in a group yet.</strong>
          ) : (
            'Every student is in a group.'
          )}
        </p>
        <div className="leave-groups">
          {groups.map((g, i) => {
            const selected = active === i;
            return (
              // An unselected group is selected by a click anywhere on it (its name is the keyboard target)
              <div key={i} className={`leave-group${selected ? ' is-active' : ' is-selectable'}`} onClick={selected ? undefined : () => setActive(i)}>
                <div className="leave-group-head">
                  <button type="button" className="leave-group-select" aria-pressed={selected} onClick={() => setActive(i)}>
                    <strong>Group {i + 1}</strong>
                    <span className="text-footnote text-secondary">
                      {g.students.length} student{g.students.length === 1 ? '' : 's'}
                      {count > 1 ? (selected ? ' · selected' : ' · click to select') : ''}
                    </span>
                  </button>
                  <span className="inline">
                    {selected && (
                      <>
                        <Button size="sm" variant="secondary" disabled={!unplaced.length} onClick={() => selectAll(i)}>
                          Select all
                        </Button>
                        <Button size="sm" variant="plain" disabled={!g.students.length} onClick={() => clearGroup(i)}>
                          Clear
                        </Button>
                      </>
                    )}
                    {i > 0 && <Button variant="plain" size="sm" iconOnly icon="close" label={`Remove group ${i + 1}`} onClick={() => removeGroup(i)} />}
                  </span>
                </div>

                {/* The selected group: every student, click to move in or out; others: their students */}
                {selected ? (
                  <div className="leave-students" role="group" aria-label={`Students of group ${i + 1}`}>
                    {students.map((s) => {
                      const k = groupIndex(s.id);
                      return (
                        <button key={s.id} type="button" className={`leave-student${k === i ? ' is-on' : ''}`} aria-pressed={k === i} onClick={() => pickStudent(s.id)}>
                          {s.fullName}
                          <span className="text-footnote text-secondary tabular">{k === i ? s.studentId : k === null ? 'no group' : `Group ${k + 1}`}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <span className="text-callout text-secondary">
                    {g.students.length ? students.filter((s) => g.students.includes(s.id)).map((s) => s.fullName).join(', ') : 'No students yet: select this group and click students.'}
                  </span>
                )}

                <span className="field-label">Offer to (the first to accept covers them)</span>
                {!advisors ? (
                  <Skeleton width="60%" />
                ) : (() => {
                  // One group per advisor: one offered another group, or already covering one, is not shown
                  const free = advisors.filter(
                    (a) =>
                      !groups.some((other, k) => k !== i && other.candidates.includes(a.id)) &&
                      !leave.groups.some((cg) => cg.coverAdvisor && cg.coverAdvisor.id === a.id)
                  );
                  if (!advisors.length) return <Notice tone="warning">No other advisor is available.</Notice>;
                  if (!free.length) return <Notice tone="warning">Every available advisor is offered another group.</Notice>;
                  return (
                    <div className="leave-pick">
                      {free.map((a) => {
                        const on = g.candidates.includes(a.id);
                        return (
                          <label key={a.id} className={on ? 'is-on' : undefined}>
                            <input type="checkbox" checked={on} onChange={() => toggleCandidate(i, a.id)} />
                            {a.fullName}
                            <AdvisorLoad now={a.assignedStudentCount} adding={on ? g.students.length : 0} />
                          </label>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
        <div>
          <Button variant="primary" loading={saving} disabled={!ready} onClick={save}>
            Send cover requests
          </Button>
        </div>
      </div>
    </Panel>
  );
}
