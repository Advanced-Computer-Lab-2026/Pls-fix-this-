import { useLayoutEffect, useRef, useState } from 'react';
import { BrandLogo, Chip } from './CardArt.jsx';
import { CardHolderDisplay } from './CardHolderDisplay.jsx';
import { CardNumberDisplay } from './CardNumberDisplay.jsx';
import { FocusBox } from './FocusBox.jsx';
import { SlideText } from './SlideText.jsx';
import { detectBrand } from './cardUtils.js';
import './paymentCard.css';

export const CARD_BACKGROUNDS = 4;

// Where `element` sits inside `ancestor` (one of its offset parents), in layout pixels
function rectWithin(element, ancestor) {
  let x = 0;
  let y = 0;
  for (let node = element; node && node !== ancestor; node = node.offsetParent) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return { x, y, width: element.offsetWidth, height: element.offsetHeight };
}

// The virtual card: purely a picture of what is being typed. It is decorative (aria-hidden); the
// labelled inputs carry the meaning.
//   data: { number, name, month, year, cvv }   focused: 'number' | 'name' | 'expiry' | 'cvv' | null
//   brand: defaults to the brand detected from the number
//   background: 0..CARD_BACKGROUNDS-1, which of the card designs to show
//   onFieldClick(field): a part of the card was clicked ('number' | 'name' | 'expiry')
//   numberChars: what the number shows when its digits are not known (see CardNumberDisplay)
export function CardPreview({
  data,
  focused = null,
  brand = detectBrand(data.number),
  background = 0,
  onFieldClick,
  numberChars,
}) {
  const frontRef = useRef(null);
  const regions = { number: useRef(null), name: useRef(null), expiry: useRef(null) };
  const [focusRect, setFocusRect] = useState(null);
  const flipped = focused === 'cvv';

  // Measure the focused part of the card; again when the card itself is resized
  useLayoutEffect(() => {
    const region = regions[focused]?.current;
    const front = frontRef.current;
    if (!region || !front) {
      setFocusRect(null);
      return undefined;
    }
    const measure = () => setFocusRect(rectWithin(region, front));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(front);
    return () => observer.disconnect();
    // The refs are stable; only the focused field decides what is measured
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  const pick = (field) => () => onFieldClick?.(field);

  return (
    <div className="pc-card-size" aria-hidden="true">
      <div
        className={`pc-card pc-bg-${background % CARD_BACKGROUNDS}${flipped ? ' is-flipped' : ''}`}
        data-testid="card-preview"
        data-flipped={flipped}
      >
        <div className="pc-face pc-front" ref={frontRef}>
          <FocusBox rect={focusRect} />
          <div className="pc-top">
            <Chip />
            <span className="pc-brand-slot">
              <BrandLogo key={brand} brand={brand} />
            </span>
          </div>
          <div className="pc-number" ref={regions.number} onClick={pick('number')}>
            <CardNumberDisplay number={data.number} brand={brand} chars={numberChars} />
          </div>
          <div className="pc-bottom">
            <div className="pc-holder" ref={regions.name} onClick={pick('name')}>
              <span className="pc-label">Card Holder</span>
              <CardHolderDisplay name={data.name} />
            </div>
            <div className="pc-expiry" ref={regions.expiry} onClick={pick('expiry')}>
              <span className="pc-label">Expires</span>
              <span className="pc-expiry-value">
                <SlideText value={data.month || 'MM'} />
                <span>/</span>
                <SlideText value={data.year ? String(data.year).slice(2) : 'YY'} />
              </span>
            </div>
          </div>
        </div>

        <div className="pc-face pc-back">
          <div className="pc-strip" />
          <div className="pc-cvv">
            <span className="pc-label">CVV</span>
            {/* Never the digits themselves: one star per digit typed */}
            <span className="pc-cvv-band" data-testid="card-cvv-display">
              {'*'.repeat(String(data.cvv ?? '').length)}
            </span>
            <span className="pc-brand-slot">
              <BrandLogo key={brand} brand={brand} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
