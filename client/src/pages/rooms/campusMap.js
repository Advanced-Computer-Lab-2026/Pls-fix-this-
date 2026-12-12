// Buildings C and D, traced from the GUC campus map (the roof of each wing, in the map's own pixel
// coordinates; the walls are drawn below the roof, WALL units high). Each wing has an axis, a line through
// its middle from end to end, that rooms are placed along: room 01 at the start, room 12 at the end.
// Not to scale: a demo of where a room roughly is.

export const ROOMS_PER_FLOOR = 12;
export const WALL = 6;

// D stands to the right of C with a wide road between them on the real map; here it is moved closer
// (D_SHIFT) so both fit the booking panel at a readable size
const D_SHIFT = -150;

// What the map shows: both buildings, or one (when the room list is filtered to it)
export const VIEWBOXES = {
  '': '36 583 398 148',
  C: '36 583 196 148',
  D: '238 583 196 148',
};

export const BUILDING_LABELS = [
  { building: 'C', x: 44, y: 591 },
  { building: 'D', x: 244, y: 591 },
];

const RAW_WINGS = {
  // ---- Building C: C1 the hub, C3 + C4 to the north, C2 east, C6 + C7 west, C5 south ----
  C4: { building: 'C', points: [[136, 595.5], [226, 595.5], [226, 613], [160, 613]], axis: [168, 604, 220, 604], label: [200, 604] },
  C3: { building: 'C', points: [[135, 595.5], [160, 613], [160, 634], [132.5, 634]], axis: [146, 603, 146, 629], label: [147, 622] },
  C1: { building: 'C', points: [[106, 651], [116, 636], [161, 636], [167.5, 642.5], [167.5, 662.5], [147.5, 679], [112.5, 679], [106, 666]], axis: [114, 650, 160, 666], label: [137, 657] },
  C2: { building: 'C', points: [[169, 640], [223, 640], [223, 658], [169, 658]], axis: [175, 649, 217, 649], label: [196, 649] },
  C6: { building: 'C', points: [[53.5, 650], [105.5, 649.5], [104.5, 668.5], [75, 668.5]], axis: [80, 659, 100, 659], label: [90, 659] },
  C7: { building: 'C', points: [[53.5, 650], [75, 668.5], [71, 717], [43.5, 717]], axis: [58, 668, 58, 712], label: [58, 694] },
  C5: { building: 'C', points: [[112.5, 680], [140, 680], [140, 717], [112, 717]], axis: [126, 686, 126, 712], label: [126, 702] },

  // ---- Building D: D1 the hub, D3 north-west, D4 west, D5 east, D6 + D7 south ----
  D3: { building: 'D', points: [[393.5, 597.5], [482.5, 597.5], [487.5, 632.5], [461, 632.5], [460, 615.5], [393.5, 615.5]], axis: [400, 606, 472, 612], label: [432, 606] },
  D4: { building: 'D', points: [[396, 643], [452.5, 643], [453.5, 661], [396, 662.5]], axis: [402, 652, 447, 652], label: [424, 652] },
  D1: { building: 'D', points: [[461, 634], [487.5, 634], [515, 651], [515, 671], [502.5, 679], [477.5, 679], [455, 662.5], [454, 644]], axis: [464, 646, 504, 670], label: [484, 657] },
  D5: { building: 'D', points: [[515.5, 651], [570, 651], [570, 670], [515.5, 671]], axis: [521, 661, 564, 661], label: [543, 661] },
  D6: { building: 'D', points: [[478, 679.5], [502.5, 679.5], [506, 700.5], [481, 720]], axis: [490, 684, 492, 706], label: [492, 693] },
  D7: { building: 'D', points: [[506, 700.5], [576, 700.5], [576.5, 721], [481, 721]], axis: [512, 711, 570, 711], label: [542, 711] },
};

export const WINGS = Object.fromEntries(
  Object.entries(RAW_WINGS).map(([part, wing]) => {
    const dx = wing.building === 'D' ? D_SHIFT : 0;
    const [x1, y1, x2, y2] = wing.axis;
    return [part, {
      ...wing,
      points: wing.points.map(([x, y]) => [x + dx, y]),
      axis: [x1 + dx, y1, x2 + dx, y2],
      label: [wing.label[0] + dx, wing.label[1]],
    }];
  }),
);

// The walls of a wing: one face per roof edge, hanging WALL units down (only the faces that show,
// the ones whose roof edge runs left to right on the south side, are visible once the roofs are drawn)
export function wallFaces(points) {
  return points.map(([x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % points.length];
    return [[x1, y1], [x2, y2], [x2, y2 + WALL], [x1, y1 + WALL]];
  });
}

// Where room `number` (1-12) of a wing sits on the map: the same spot on every floor
export function roomPoint(part, number) {
  const wing = WINGS[part];
  if (!wing) return null;
  const [x1, y1, x2, y2] = wing.axis;
  const t = (Math.min(Math.max(number, 1), ROOMS_PER_FLOOR) - 1) / (ROOMS_PER_FLOOR - 1);
  return { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };
}

// "C7.203" -> { code, building: 'C', part: 'C7', floor: 2 }, for pages that only have the room's code
export function roomFromCode(code) {
  const match = /^(([CD])\d)\.(\d)\d{2}$/.exec(String(code));
  return match ? { code, building: match[2], part: match[1], floor: Number(match[3]) } : null;
}
