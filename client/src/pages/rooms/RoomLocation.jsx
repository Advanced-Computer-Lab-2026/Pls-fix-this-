// Where a study room is, for the booking panel (a demo, not a survey). Two views:
//  1. buildings C and D as they are on the campus map, the room's wing in orange with a pin on the room;
//  2. that wing's three floors stacked (1 at the bottom), twelve rooms each.
// "C6.203" is in wing C6, on floor 2, room 03: the same spot as C6.103, one floor up.
//   room: { code: 'C7.203', building: 'C', part: 'C7', floor: 2 }
//   onlyBuilding: 'C' | 'D' when the room list is filtered to one building (the map then shows only it)
//   wide: lay the map and the floors side by side, for a full-width spot (a booking's drop-down)
import { BUILDING_LABELS, ROOMS_PER_FLOOR, VIEWBOXES, WINGS, roomPoint, wallFaces } from './campusMap.js';
import './rooms.css';

const FLOORS = [3, 2, 1]; // top to bottom

// "C7.203" -> 3 (the room's place along its wing, 1-12)
const roomNumber = (code) => Math.min(Math.max(Number(String(code).slice(-2)) || 1, 1), ROOMS_PER_FLOOR);

export function RoomLocation({ room, onlyBuilding = '', wide = false }) {
  const number = roomNumber(room.code);
  const pin = roomPoint(room.part, number);
  const shown = Object.entries(WINGS).filter(([, wing]) => !onlyBuilding || wing.building === onlyBuilding);
  const stateOf = (part, wing) => (part === room.part ? ' is-room' : wing.building === room.building ? ' is-building' : '');
  const below = room.floor > 1 ? `${room.part}.${room.floor - 1}${String(number).padStart(2, '0')}` : null;

  return (
    <figure className={`room-location${wide ? ' is-wide' : ''}`}>
      <svg className="room-map" viewBox={VIEWBOXES[onlyBuilding] ?? VIEWBOXES['']} role="img" aria-label={`Campus map: ${room.code} in wing ${room.part} of building ${room.building}`}>
        {BUILDING_LABELS.filter(({ building }) => !onlyBuilding || building === onlyBuilding).map(({ building, x, y }) => (
          <text key={building} x={x} y={y} className={`room-map-building${building === room.building ? ' is-on' : ''}`}>
            Building {building}
          </text>
        ))}

        {/* walls first, then every roof on top, so each wing reads as a block like on the campus map */}
        {shown.map(([part, wing]) =>
          wallFaces(wing.points).map((face, i) => (
            <polygon key={`${part}-${i}`} points={face.map((p) => p.join(',')).join(' ')} className={`room-map-wall${stateOf(part, wing)}`} />
          )),
        )}
        {shown.map(([part, wing]) => (
          <polygon key={part} points={wing.points.map((p) => p.join(',')).join(' ')} className={`room-map-wing${stateOf(part, wing)}`} />
        ))}
        {shown
          .filter(([part]) => part !== room.part)
          .map(([part, wing]) => (
            <text key={part} x={wing.label[0]} y={wing.label[1]} className="room-map-label">
              {part}
            </text>
          ))}

        {pin && (
          <g transform={`translate(${pin.x} ${pin.y})`} className="room-map-pin">
            <circle r="7" className="room-map-pin-halo" />
            <path d="M0 0 C -6 -8 -7 -11 -7 -14 A 7 7 0 1 1 7 -14 C 7 -11 6 -8 0 0 Z" />
            <circle cy="-14" r="2.6" className="room-map-pin-dot" />
          </g>
        )}
      </svg>

      <div className="room-location-details">
      <div className="room-floors" role="img" aria-label={`Wing ${room.part}: room ${number} on floor ${room.floor} of 3`}>
        {FLOORS.map((floor) => (
          <div key={floor} className={`room-floor${floor === room.floor ? ' is-on' : ''}`}>
            <span className="room-floor-name">Floor {floor}</span>
            <span className="room-floor-rooms">
              {Array.from({ length: ROOMS_PER_FLOOR }, (_, k) => {
                const here = k + 1 === number;
                return <span key={k} className={`room-floor-room${here && floor === room.floor ? ' is-room' : here ? ' is-column' : ''}`} />;
              })}
            </span>
          </div>
        ))}
      </div>

      <figcaption className="text-footnote text-secondary">
        Wing {room.part}, floor {room.floor}, room {number} of {ROOMS_PER_FLOOR}
        {below ? `, directly above ${below}` : ', on the ground floor'}. Locations are approximate.
      </figcaption>
      </div>
    </figure>
  );
}
