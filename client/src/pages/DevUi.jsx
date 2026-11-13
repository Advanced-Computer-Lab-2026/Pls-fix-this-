// The design system on one page, for judging the look and feel (development builds only: /dev/ui).
import { useState } from 'react';
import { PageHeader } from '../components/layout/PageHeader.jsx';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Field,
  Input,
  Panel,
  Select,
  TextArea,
  useToast,
} from '../components/ui';
import { TodaySchedule } from './home/StudentPanels.jsx';
import './dev-ui.css';

// An example student week, for the "Today's schedule" examples below
const slot = (id, day, startTime, endTime, courseCode, courseName, type, groupNumber, room, instructor) => ({
  slotId: id, day, startTime, endTime, courseCode, courseName, type, groupNumber, room, instructor,
});
const WEEK = [
  slot('1', 'Sun', '08:30', '10:00', 'CSEN 401', 'Computer Programming Lab', 'Lecture', 1, 'H14', 'Dr. Nada Sharaf'),
  slot('2', 'Sun', '10:15', '11:45', 'CSEN 402', 'Computer Organization', 'Tutorial', 7, 'C7.203', 'Eng. Omar Ali'),
  slot('3', 'Sun', '12:00', '13:30', 'MATH 401', 'Mathematics IV', 'Lab', 7, 'C6.101', null),
  slot('4', 'Sun', '13:45', '15:15', 'DMET 502', 'Computer Graphics', 'Lecture', 2, 'H9', 'Dr. Rimon Elias'),
  slot('5', 'Sat', '10:15', '11:45', 'CSEN 403', 'Concepts of Programming Languages', 'Lecture', 1, 'H12', 'Dr. Haythem Ismail'),
  slot('6', 'Sat', '12:00', '13:30', 'CSEN 403', 'Concepts of Programming Languages', 'Tutorial', 7, 'C3.110', null),
];
// Sunday 11:00: one class finished, one in progress, one next. Friday: no classes; Saturday is next
const SUNDAY_11AM = new Date(2026, 10, 8, 11, 0);
const FRIDAY = new Date(2026, 10, 13, 9, 0);

const SAMPLE = [
  { _id: '1', code: 'CSEN 102', name: 'Introduction to Computer Science', hours: 6, status: 'Active' },
  { _id: '2', code: 'CSEN 202', name: 'Introduction to Programming', hours: 6, status: 'Active' },
  { _id: '3', code: 'MATH 103', name: 'Mathematics I', hours: 8, status: 'Draft' },
  { _id: '4', code: 'DMET 501', name: 'Introduction to Media Engineering', hours: 4, status: 'Deleted' },
];
const TONES = { Active: 'success', Draft: 'warning', Deleted: 'danger' };

export default function DevUi() {
  const toast = useToast();
  const [dialog, setDialog] = useState(false);
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState('csen');

  return (
    <div className="dev-ui">
      <PageHeader
        title="Design system"
        subtitle="Every building block in one place. Switch pages to see the menu's indicator slide."
        back={{ to: '/', label: 'Home' }}
        actions={<Button variant="primary" icon="plus">Primary action</Button>}
      />

      <Panel title="Type" description="Size, leading and tracking change together; large text is tighter.">
        <div className="dev-stack">
          <p className="text-large">Large title</p>
          <p className="text-title1">Title 1</p>
          <p className="text-title2">Title 2</p>
          <p className="text-title3">Title 3</p>
          <p>Body: the default for reading. Comfortable leading, tracking close to zero.</p>
          <p className="text-callout">Callout: slightly smaller, for dense lists.</p>
          <p className="text-footnote text-secondary">Footnote: secondary details.</p>
          <p className="text-caption text-secondary">Caption: the smallest, a little wider spaced.</p>
        </div>
      </Panel>

      <Panel title="Buttons" description="They answer on press, not release. Try pressing and holding.">
        <div className="dev-row">
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="plain">Plain</Button>
          <Button variant="destructive" icon="trash">
            Delete
          </Button>
          <Button variant="secondary" loading>
            Saving
          </Button>
          <Button variant="secondary" disabled>
            Disabled
          </Button>
          <Button variant="secondary" size="sm" icon="edit">
            Small
          </Button>
          <Button variant="secondary" iconOnly icon="edit" label="Edit" />
        </div>
      </Panel>

      <Panel title="Fields" description="Errors appear as you type, beside the field.">
        <div className="dev-grid">
          <Field label="Course code" hint="Like CSEN 102" error={/^[A-Za-z]{2,5}\s*\d{3,4}$/.test(code) ? '' : 'Use letters then numbers, e.g. CSEN 102'}>
            <Input value={code} onChange={(event) => setCode(event.target.value)} />
          </Field>
          <Field label="Course type">
            <Select defaultValue="core">
              <option value="core">Core</option>
              <option value="elective">Elective</option>
              <option value="huma">Humanities</option>
            </Select>
          </Field>
          <Field label="Notes" optional>
            <TextArea placeholder="Anything the next person should know" />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Table"
        description="Rows answer the press at once."
        padded={false}
        actions={
          <Button size="sm" variant="secondary" onClick={() => setLoading((l) => !l)}>
            {loading ? 'Show rows' : 'Show loading'}
          </Button>
        }
      >
        <DataTable
          label="Sample courses"
          loading={loading}
          rows={SAMPLE}
          onRowClick={(row) => toast.info(`Opened ${row.code}`)}
          columns={[
            { key: 'code', header: 'Code', render: (row) => <strong>{row.code}</strong> },
            { key: 'name', header: 'Name' },
            { key: 'hours', header: 'Hours', align: 'end' },
            { key: 'status', header: 'Status', render: (row) => <Badge tone={TONES[row.status]}>{row.status}</Badge> },
          ]}
        />
      </Panel>

      <Panel title="Feedback" description="Toasts can be swiped away to the right; pull them left and they resist.">
        <div className="dev-row">
          <Button onClick={() => toast.success('Term created')}>Success toast</Button>
          <Button onClick={() => toast.error('Could not save the course. Try again.')}>Error toast</Button>
          <Button onClick={() => toast.info('Course deleted', { action: { label: 'Undo', onClick: () => toast.success('Restored') } })}>
            Toast with action
          </Button>
          <Button variant="destructive" onClick={() => setDialog(true)}>
            Open confirm dialog
          </Button>
        </div>
        <div className="dev-row dev-badges">
          <Badge>Neutral</Badge>
          <Badge tone="accent">Accent</Badge>
          <Badge tone="success">Success</Badge>
          <Badge tone="warning">Warning</Badge>
          <Badge tone="danger">Danger</Badge>
        </div>
      </Panel>

      <div className="dev-ui-pair">
        <div>
          <p className="dev-caption text-footnote text-secondary">Example: a day with classes (Sunday, 11:00)</p>
          <TodaySchedule status="ready" slots={WEEK} now={SUNDAY_11AM} />
        </div>
        <div>
          <p className="dev-caption text-footnote text-secondary">Example: no classes today (Friday)</p>
          <TodaySchedule status="ready" slots={WEEK} now={FRIDAY} />
        </div>
      </div>

      <Panel title="Empty state">
        <EmptyState icon="courses" title="No courses yet" action={<Button variant="primary" icon="plus">Add a course</Button>}>
          Courses you add, or import from a CSV file, will appear here.
        </EmptyState>
      </Panel>

      <ConfirmDialog
        open={dialog}
        destructive
        title="Delete CSEN 102?"
        message="It will be removed from the catalogue. Its past offerings are kept as history."
        confirmLabel="Delete course"
        onCancel={() => setDialog(false)}
        onConfirm={() => {
          setDialog(false);
          toast.success('CSEN 102 deleted');
        }}
      />
    </div>
  );
}
