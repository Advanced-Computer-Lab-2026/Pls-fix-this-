// Sprint 3: an advisor files a sick leave (no approval: it starts at once and the Coordinator arranges
// cover), then sees it read-only: the return date, who covers which students, and each student's status.
// Once back, a summary of what changed comes first, until they press Done.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDate } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, DescriptionList, Field, Input, Notice, Panel, Skeleton, TextArea, useToast } from '../../components/ui';
import { WelcomeBack } from './LeaveParts.jsx';
import { HandoverReport } from './HandoverReport.jsx';
import './leaves.css';

export const LEAVE_STATUS = {
  awaiting_cover: { label: 'Waiting for cover', tone: 'warning' },
  covered: { label: 'Covered', tone: 'success' },
  ended: { label: 'Ended', tone: 'neutral' },
};

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

export function SickLeavePage() {
  const toast = useToast();
  const { data, error, reload } = useLoad(() => api.get('/advisor-leaves/mine'), []);
  const [form, setForm] = useState({ expectedReturn: '', reason: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const current = data?.leave && data.leave.status !== 'ended' ? data.leave : null;

  async function file(event) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      await api.post('/advisor-leaves', form);
      toast.success('Sick leave filed. The coordinator will arrange cover for your students.');
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader title="Sick leave" subtitle="Another advisor covers your advising students until you are back." />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {!data ? (
        <Skeleton width="100%" height="10rem" />
      ) : current ? (
        <div className="stack">
          <Panel title="Your sick leave" actions={<Badge tone={LEAVE_STATUS[current.status].tone}>{LEAVE_STATUS[current.status].label}</Badge>}>
            <DescriptionList
              columns={3}
              items={[
                { label: 'Since', value: formatDate(current.startDate) },
                { label: 'Expected back', value: formatDate(current.expectedReturn) },
                { label: 'Reason', value: current.reason || '—' },
              ]}
            />
            <ul className="leave-offers">
              {current.groups.map((g) => (
                <li key={g.id}>
                  <Badge tone={g.coverAdvisor ? 'success' : 'warning'}>
                    {g.students.length} student{g.students.length === 1 ? '' : 's'}: {g.coverAdvisor ? `covered by ${g.coverAdvisor.fullName}` : 'waiting for cover'}
                  </Badge>
                </li>
              ))}
            </ul>
            <p className="text-footnote text-secondary">
              While you are away you can view your students but not act for them; their cover does. They come back to you on the return date, or earlier if the coordinator ends the leave.
            </p>
          </Panel>
          <Panel title="Your students" description="Where each one stands now (read-only).">
            <HandoverReport report={data.report} empty="You have no advising students." />
          </Panel>
        </div>
      ) : data.returned ? (
        <WelcomeBack leave={data.leave} returned={data.returned} onDone={reload} />
      ) : (
        <Panel title="File a sick leave" description="No approval is needed: your students are offered to other advisors straight away.">
          <form className="stack-sm" onSubmit={file} noValidate>
            {formError && <Notice tone="danger">{formError}</Notice>}
            <div className="form-fields">
              <Field label="Expected return date">
                <Input type="date" min={tomorrow()} value={form.expectedReturn} onChange={(e) => setForm((f) => ({ ...f, expectedReturn: e.target.value }))} required />
              </Field>
            </div>
            <Field label="Reason" optional hint="Seen by the coordinator only.">
              <TextArea rows={3} maxLength={300} value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
            </Field>
            <div>
              <Button type="submit" variant="primary" loading={saving} disabled={!form.expectedReturn}>
                File sick leave
              </Button>
            </div>
            {data.leave?.status === 'ended' && (
              <p className="text-footnote text-secondary">Your last sick leave ended on {formatDate(data.leave.endedAt)}.</p>
            )}
          </form>
        </Panel>
      )}
    </>
  );
}
