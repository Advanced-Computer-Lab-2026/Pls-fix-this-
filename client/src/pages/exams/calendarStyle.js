// Positions from examCalendar.js (px, and days out of 7) as inline styles
export const px = (n) => `${Math.round(n * 10) / 10}px`;
export const box = (top, height) => ({ top: px(top), height: px(height) });
// left and width in days, inside the seven columns, with a small margin
export const across = (left, width) => ({ left: `calc(${(left / 7) * 100}% + 4px)`, width: `calc(${(width / 7) * 100}% - 7px)` });
