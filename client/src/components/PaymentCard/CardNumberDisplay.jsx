import { SlideText } from './SlideText.jsx';
import { cardDisplayChars } from './cardUtils.js';

// The number on the card, one sliding character per mask position: '#' until typed, the first and
// last four digits as typed, the digits between them as '*'.
//   chars: the characters to show instead, when the digits are not known here (Stripe's hosted
//   field keeps them to itself)
export function CardNumberDisplay({ number, brand, chars: given }) {
  const chars = given ?? cardDisplayChars(number, brand);
  return (
    <span className="pc-number-chars" data-testid="card-number-display" data-value={chars.join('')}>
      {chars.map((char, index) =>
        char === ' ' ? (
          // The mask changes with the brand, so the brand is part of each position's identity
          <span key={`${brand}-${index}`} className="pc-number-gap" />
        ) : (
          <SlideText key={`${brand}-${index}`} value={char} className="pc-number-char" />
        )
      )}
    </span>
  );
}
