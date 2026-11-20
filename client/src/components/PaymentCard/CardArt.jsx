// The card's drawings: the chip and a mark per brand. Drawn here as simple SVG (no image files, no
// hot-linking), sized by the card's own type scale.
import { BRAND_NAMES } from './cardUtils.js';

export function Chip() {
  return (
    <svg className="pc-chip" viewBox="0 0 50 38" aria-hidden="true">
      <rect x="0.75" y="0.75" width="48.5" height="36.5" rx="6" fill="#d9b563" stroke="#9c7a2e" strokeWidth="1.5" />
      <path
        d="M0 13h17v12H0M50 13H33v12h17M17 13c0-7 4-9 8-13M33 13c0-7-4-9-8-13M17 25c0 7 4 9 8 13M33 25c0 7-4 9-8 13M17 19h16"
        fill="none"
        stroke="#9c7a2e"
        strokeWidth="1.5"
      />
    </svg>
  );
}

const wordmark = { fontFamily: 'system-ui, Arial, sans-serif', fontWeight: 800, fill: '#fff' };

const MARKS = {
  visa: (
    <text x="100" y="47" textAnchor="end" fontSize="42" fontStyle="italic" letterSpacing="-1" {...wordmark}>
      VISA
    </text>
  ),
  mastercard: (
    <>
      <circle cx="56" cy="30" r="24" fill="#eb001b" />
      <circle cx="80" cy="30" r="24" fill="#f79e1b" fillOpacity="0.88" />
    </>
  ),
  amex: (
    <>
      <rect x="30" y="6" width="70" height="48" rx="6" fill="#2e77bc" />
      <text x="65" y="38" textAnchor="middle" fontSize="22" {...wordmark}>
        AMEX
      </text>
    </>
  ),
  discover: (
    <>
      <text x="80" y="38" textAnchor="end" fontSize="18" {...wordmark}>
        DISC
      </text>
      <circle cx="91" cy="31" r="9" fill="#f58220" />
    </>
  ),
  unionpay: (
    <>
      <path d="M38 8h20l-8 44H30z" fill="#e21836" />
      <path d="M58 8h20l-8 44H50z" fill="#00447c" />
      <path d="M78 8h22l-8 44H70z" fill="#007b84" />
    </>
  ),
  dinersclub: (
    <>
      <circle cx="74" cy="30" r="23" fill="none" stroke="#fff" strokeWidth="4" />
      <path d="M66 14v32M82 14v32" stroke="#fff" strokeWidth="4" />
    </>
  ),
  jcb: (
    <>
      <rect x="34" y="6" width="20" height="48" rx="7" fill="#0b4ea2" />
      <rect x="57" y="6" width="20" height="48" rx="7" fill="#e21836" />
      <rect x="80" y="6" width="20" height="48" rx="7" fill="#1a7f3c" />
    </>
  ),
  troy: (
    <text x="100" y="42" textAnchor="end" fontSize="30" {...wordmark}>
      troy
    </text>
  ),
  // No brand yet: the contactless waves every card carries
  unknown: (
    <path
      d="M66 16c8 8 8 20 0 28M76 9c12 12 12 30 0 42M86 2c16 16 16 40 0 56"
      fill="none"
      stroke="#fff"
      strokeOpacity="0.75"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
  ),
};

// Keyed by brand where it is used, so a new brand's mark animates in
export function BrandLogo({ brand = 'unknown' }) {
  return (
    <svg className="pc-brand" viewBox="0 0 104 60" data-brand={brand} data-testid="card-brand" aria-hidden="true">
      <title>{BRAND_NAMES[brand] ?? BRAND_NAMES.unknown}</title>
      {MARKS[brand] ?? MARKS.unknown}
    </svg>
  );
}
