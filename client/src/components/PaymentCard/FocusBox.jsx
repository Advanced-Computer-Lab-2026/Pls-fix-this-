// The highlight that moves over the card to the part matching the focused input.
//   rect: { x, y, width, height } inside the card's front face, or null to hide it
// With no rect it rests at the size of the whole card, so it grows from and shrinks back to the card.
export function FocusBox({ rect }) {
  const style = rect
    ? { width: `${rect.width}px`, height: `${rect.height}px`, transform: `translate(${rect.x}px, ${rect.y}px)` }
    : undefined;
  return <span className={`pc-focus-box${rect ? ' is-active' : ''}`} style={style} data-testid="card-focus-box" />;
}
