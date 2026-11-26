// The instructor picker of the offering forms (New offering and Edit offering): a search (name or
// email), who to show (everyone, lecturers "Dr." or teaching assistants "Eng."), the chosen ones as
// chips, and every instructor as a card: click to choose, click again to remove.
//   instructors: every instructor ({ _id, name, email }); chosenIds: the chosen ids; onToggle(id)
import { useState } from 'react';
import { Icon, Notice, PersonAvatar } from '../../components/ui';

const INSTRUCTOR_FILTERS = {
  all: () => true,
  lecturers: (i) => /^dr\.?\s/i.test(i.name),
  tas: (i) => /^eng\.?\s/i.test(i.name),
};

const roleOf = (i) =>
  INSTRUCTOR_FILTERS.lecturers(i) ? { id: 'lecturer', label: 'Lecturer' } : INSTRUCTOR_FILTERS.tas(i) ? { id: 'ta', label: 'TA' } : null;

export function InstructorPicker({ instructors, chosenIds, onToggle }) {
  const [instructorSearch, setInstructorSearch] = useState('');
  const [instructorFilter, setInstructorFilter] = useState('all');

  if (instructors.length === 0) return <Notice>No instructors exist yet.</Notice>;

  const search = instructorSearch.trim().toLowerCase();
  const chosenInstructors = instructors.filter((i) => chosenIds.includes(i._id));
  // The cards: every instructor matching the search and the filter, chosen ones included
  const shownInstructors = instructors.filter(
    (i) => INSTRUCTOR_FILTERS[instructorFilter](i) && (!search || `${i.name} ${i.email ?? ''}`.toLowerCase().includes(search))
  );
  const filterCounts = Object.fromEntries(Object.entries(INSTRUCTOR_FILTERS).map(([key, test]) => [key, instructors.filter(test).length]));

  return (
    <div className="instructor-picker">
      {/* Search, and who to show: everyone, lecturers (Dr.) or teaching assistants (Eng.) */}
      <div className="instructor-picker-tools">
        <label className="instructor-picker-search">
          <Icon name="search" size={16} className="instructor-picker-search-icon" />
          <input
            type="search"
            className="input"
            aria-label="Search instructors"
            value={instructorSearch}
            onChange={(e) => setInstructorSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
            placeholder="Search by name or email"
          />
        </label>
        <div className="instructor-picker-filter" role="group" aria-label="Show">
          {[
            ['all', 'All'],
            ['lecturers', 'Lecturers'],
            ['tas', 'TAs'],
          ].map(([value, text]) => (
            <button
              key={value}
              type="button"
              className={instructorFilter === value ? 'is-on' : undefined}
              aria-pressed={instructorFilter === value}
              onClick={() => setInstructorFilter(value)}
            >
              {text}
              <span className="tabular">{filterCounts[value]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* The chosen ones, whatever the search or filter; × removes one */}
      <div className="instructor-picker-chosen" aria-live="polite">
        <span className="instructor-picker-chosen-label">
          {chosenInstructors.length ? `${chosenInstructors.length} chosen` : 'None chosen yet'}
        </span>
        {chosenInstructors.map((i) => (
          <button key={i._id} type="button" className="instructor-chip" onClick={() => onToggle(i._id)} aria-label={`Remove ${i.name}`}>
            {i.name}
            <Icon name="close" size={12} strokeWidth={2.5} />
          </button>
        ))}
      </div>

      {shownInstructors.length === 0 ? (
        <p className="instructor-picker-empty text-callout text-secondary">No instructor matches “{instructorSearch.trim()}”.</p>
      ) : (
        <div className="instructor-grid" role="group" aria-label="Instructors">
          {shownInstructors.map((i) => {
            const on = chosenIds.includes(i._id);
            const role = roleOf(i);
            return (
              <button
                key={i._id}
                type="button"
                className={`instructor-card${on ? ' is-on' : ''}${role ? ` is-${role.id}` : ''}`}
                aria-pressed={on}
                onClick={() => onToggle(i._id)}
              >
                <PersonAvatar name={i.name} />
                <span className="instructor-card-text">
                  <span className="instructor-card-name" title={i.name}>{i.name}</span>
                  <span className="instructor-card-meta">
                    {role && <span className={`instructor-card-role is-${role.id}`}>{role.label}</span>}
                    {i.email && <span className="instructor-card-email" title={i.email}>{i.email}</span>}
                  </span>
                </span>
                <span className="instructor-card-check" aria-hidden="true">
                  {on && <Icon name="check" size={13} strokeWidth={2.75} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
