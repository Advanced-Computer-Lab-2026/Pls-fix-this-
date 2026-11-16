import { SlideText } from './SlideText.jsx';

// The name on the card, upper-cased, each letter arriving on its own. Empty: the placeholder.
export function CardHolderDisplay({ name }) {
  const text = name.replace(/\s+/g, ' ').trimStart().toUpperCase();
  if (!text) return <SlideText value="FULL NAME" className="pc-name" />;
  return (
    <span className="pc-name" data-testid="card-holder-display">
      {[...text].map((letter, index) => (
        // Keyed by position and letter, so only a letter that changed animates
        <span key={`${index}-${letter}`} className="pc-name-letter">
          {letter}
        </span>
      ))}
    </span>
  );
}
