import { useState } from 'react';

// One piece of text on the card (a digit, 'MM', the name placeholder) that slides when it changes:
// the new value rises into place while the old one leaves upwards and fades.
export function SlideText({ value, className = '' }) {
  const [shown, setShown] = useState(value);
  const [leaving, setLeaving] = useState(null);

  // Derived during render: the value changed, so the one on screen becomes the one leaving
  if (value !== shown) {
    setLeaving((previous) => ({ value: shown, id: (previous?.id ?? 0) + 1 }));
    setShown(value);
  }

  return (
    <span className={`pc-slide ${className}`}>
      {leaving && (
        <span key={`out-${leaving.id}`} className="pc-slide-out" onAnimationEnd={() => setLeaving(null)}>
          {leaving.value}
        </span>
      )}
      <span key={`in-${shown}`} className="pc-slide-in" data-current>
        {shown}
      </span>
    </span>
  );
}
