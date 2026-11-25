// The departments courses belong to, worked out from the letters their code starts with, and each
// department's picture (shown on the course cards). Pure.
//   CSEN (with CSIS), DMET, Chemistry, Physics, Math, Electronics, Communication,
//   German, Humanities (Seminar, Introduction to Management, Project Management), English, Drawing
import csen from '../../assets/departments/csen.jpeg';
import dmet from '../../assets/departments/dmet.png';
import chemistry from '../../assets/departments/chemistry.jpeg';
import physics from '../../assets/departments/physics.jpeg';
import math from '../../assets/departments/math.jpeg';
import electronics from '../../assets/departments/electronics.jpeg';
import communication from '../../assets/departments/communication.jpeg';
import humanities from '../../assets/departments/humanities.jpeg';
import german from '../../assets/departments/german.webp';
import english from '../../assets/departments/english.jpg';
import drawing from '../../assets/departments/drawing.jpeg';

// Each department and the code prefixes that belong to it (compared without case, so CHEMp and
// CHEMt are Chemistry and PHYSp / PHYSt are Physics)
export const DEPARTMENTS = [
  { name: 'CSEN', image: csen, prefixes: ['CSEN', 'CSIS'] },
  { name: 'DMET', image: dmet, prefixes: ['DMET'] },
  { name: 'Chemistry', image: chemistry, prefixes: ['CHEM', 'CHEMP', 'CHEMT'] },
  { name: 'Physics', image: physics, prefixes: ['PHYS', 'PHYSP', 'PHYST'] },
  { name: 'Math', image: math, prefixes: ['MATH'] },
  { name: 'Electronics', image: electronics, prefixes: ['ELCT'] },
  { name: 'Communication', image: communication, prefixes: ['COMM'] },
  // German 1-4 (DE): their own department, apart from the other humanities
  { name: 'German', image: german, prefixes: ['DE'] },
  // Seminar and Project Management (HUMA), Introduction to Management (MNGT)
  { name: 'Humanities', image: humanities, prefixes: ['HUMA', 'MNGT'] },
  // English for Academic Purposes, Scientific Methods, Communication and Presentation Skills,
  // Research Paper Writing: the English courses (the same list as the bachelor-eligibility rule)
  { name: 'English', image: english, prefixes: ['AS', 'SM', 'CPS', 'RPW'] },
  // Production Technology (EDPT), Engineering Drawing & Design (ENGD)
  { name: 'Drawing', image: drawing, prefixes: ['EDPT', 'ENGD'] },
];

const BY_PREFIX = new Map(DEPARTMENTS.flatMap((d) => d.prefixes.map((p) => [p, d])));

// "CSEN 102" -> "CSEN"
const prefixOf = (code = '') => /^[A-Za-z]+/.exec(code.trim())?.[0].toUpperCase() ?? '';

// The department of a course code, e.g. "CHEMp 102" -> { name: 'Chemistry', image }; a prefix that
// is not listed is its own department, without a picture
export function departmentOfCode(code) {
  const prefix = prefixOf(code);
  return BY_PREFIX.get(prefix) ?? { name: prefix || 'Other', image: null };
}

// A department's picture by its name (null when it has none)
export const departmentImage = (name) => DEPARTMENTS.find((d) => d.name === name)?.image ?? null;
