// A person in a list: a round avatar with their initials, then the name in bold and an ID or email
// under it. Every avatar shares one neutral tone; the name beside it is what identifies the person.
//   <PersonCell name={student.fullName} detail={student.studentId} />
export function initialsOf(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
}

export function PersonCell({ name, detail }) {
  return (
    <span className="person-cell">
      <span className="person-avatar" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <span className="cell-two">
        <strong>{name || '—'}</strong>
        {detail ? <span className="tabular">{detail}</span> : null}
      </span>
    </span>
  );
}
