// A person in a list: a round avatar with their initials, then the name in bold and an ID or email
// under it. The avatar's colour comes from the name, so the same person always has the same colour.
//   <PersonCell name={student.fullName} detail={student.studentId} />
const TONES = 6;

export function initialsOf(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
}

function toneOf(name) {
  let hash = 0;
  for (const ch of String(name ?? '')) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return hash % TONES;
}

// The round initials avatar on its own (e.g. inside a card)
export function PersonAvatar({ name }) {
  return (
    <span className={`person-avatar person-tone-${toneOf(name)}`} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

// The first name on one line, the rest of the name (the last name) on the next
function splitName(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  return [words[0] ?? '', words.slice(1).join(' ')];
}

export function PersonCell({ name, detail }) {
  const [first, rest] = splitName(name);
  return (
    <span className="person-cell">
      <PersonAvatar name={name} />
      <span className="cell-two">
        {first ? (
          <strong className="person-name">
            <span>{first}</span>
            {rest && <span>{rest}</span>}
          </strong>
        ) : (
          <strong>—</strong>
        )}
        {detail ? <span className="tabular">{detail}</span> : null}
      </span>
    </span>
  );
}
