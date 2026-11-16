// The usable slots of a major and semester, grouped by course, as chips to tick. Slots another
// template already uses are marked with that template's name. Shared by the template wizard
// (new groups) and the template builder (editing a group).
import { Badge, Icon, Skeleton } from '../../components/ui';

export const slotLine = (s) => `${s.type} ${s.groupNumber} · ${s.day} ${s.startTime}`;

export function SlotPicker({ slots, picked, onToggle, emptyText = 'No published slots for this major and semester.' }) {
  if (!slots) {
    return (
      <div className="panel-body">
        <Skeleton width="70%" />
      </div>
    );
  }
  const byCourse = slots.reduce((map, s) => map.set(s.courseCode, [...(map.get(s.courseCode) ?? []), s]), new Map());
  if (byCourse.size === 0) return <p className="panel-body text-callout text-secondary">{emptyText}</p>;

  return [...byCourse].map(([code, courseSlots]) => (
    <section key={code} className="builder-course">
      <h3 className="text-footnote builder-course-title">{code}</h3>
      <div className="chip-group">
        {courseSlots.map((s) => {
          const on = picked.includes(String(s.slotId));
          const elsewhere = s.usedBy && !on;
          return (
            <label
              key={s.slotId}
              className={`chip${on ? ' is-on' : ''}`}
              title={elsewhere ? `Used by ${s.usedBy}` : `${s.room} · ${s.remainingCapacity} seats left`}
            >
              <input type="checkbox" checked={on} onChange={() => onToggle(String(s.slotId))} />
              {on && <Icon name="check" size={14} />}
              {slotLine(s)}
              {elsewhere && <Badge>{s.usedBy}</Badge>}
            </label>
          );
        })}
      </div>
    </section>
  ));
}
