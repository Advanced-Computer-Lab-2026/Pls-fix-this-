// The card-entry form for Stripe: the same virtual card, layout and behaviour as PaymentCardForm, but
// the card number, expiry and security code are Stripe's own hosted fields (each in a Stripe iframe),
// so the digits never pass through this app. Must be rendered inside <Elements>.
//
// Stripe only tells the page whether a field is empty, complete or invalid and which brand the
// number is, so the card on screen shows the brand, the holder's name, and stars as the student
// types, never the digits themselves.
//
// The cards saved to the student's Stripe customer are listed above the fields. Picking one fills the
// fields and the card (brand, last four digits, name, expiry) and moves to the security code, typed in
// Stripe's field, which Stripe checks against the saved card. As with PaymentCardForm, clicking a part
// of the card goes to its field: the name can be changed and the card stays picked; typing in the
// number or expiry starts a new card in Stripe's field (Stripe cannot fill its fields or reveal a saved
// card's number), keeping the name.
import { useEffect, useRef, useState } from 'react';
import { CardCvcElement, CardExpiryElement, CardNumberElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { Button, Field, Icon, Input } from '../ui';
import { CardPreview, CARD_BACKGROUNDS } from './CardPreview.jsx';
import { SavedCards, savedCardDesign } from './SavedCards.jsx';
import { cleanName, getCvvLength, getMask } from './cardUtils.js';
import { cardElementStyle } from '../../lib/stripe.js';
import './paymentCard.css';

// Stripe's brand names → the card's own drawings (CardArt.jsx)
const BRANDS = {
  visa: 'visa',
  mastercard: 'mastercard',
  amex: 'amex',
  discover: 'discover',
  diners: 'dinersclub',
  jcb: 'jcb',
  unionpay: 'unionpay',
};

const ELEMENTS = { number: CardNumberElement, expiry: CardExpiryElement, cvv: CardCvcElement };
const EMPTY_FIELD = { empty: true, complete: false, code: null, message: null };
const NO_ERRORS = { number: null, name: null, expiry: null, cvv: null };

// The messages PaymentCardForm shows (cardUtils.validateCard), for Stripe's field states
function fieldMessage(field, state, brand) {
  if (state.complete) return null;
  if (field === 'number') {
    if (state.empty) return 'Enter the card number';
    if (state.code === 'invalid_number') return 'This card number is not valid';
    return 'The card number is incomplete';
  }
  if (field === 'expiry') {
    if (state.empty || state.code === 'incomplete_expiry') return 'Enter the expiry month and year';
    return state.message ?? 'Enter the expiry month and year';
  }
  return `Enter the ${getCvvLength(brand)}-digit security code`;
}

// What the number on the card shows: '#' until typed, stars once typing starts (half of them while
// incomplete, all of them once complete)
function numberChars(state, brand) {
  const mask = [...getMask(brand)];
  const slots = mask.filter((slot) => slot === '#').length;
  const shown = state.complete ? slots : state.empty ? 0 : Math.ceil(slots / 2);
  let position = 0;
  return mask.map((slot) => {
    if (slot !== '#') return slot;
    position += 1;
    return position <= shown ? '*' : '#';
  });
}

// A saved card's number on the card: stars, then its last four digits
function savedNumberChars(brand, last4) {
  const mask = [...getMask(brand)];
  const slots = mask.filter((slot) => slot === '#').length;
  let position = 0;
  return mask.map((slot) => {
    if (slot !== '#') return slot;
    position += 1;
    const fromEnd = slots - position;
    return fromEnd < 4 ? last4[3 - fromEnd] : '*';
  });
}

// The same, as the number field shows it: •••• •••• •••• 4242
const savedNumberText = (brand, last4) =>
  savedNumberChars(brand, last4)
    .map((char) => (char === '*' ? '•' : char))
    .join('');

// A key that changes what is in a field (typing, deleting, pasting), not one that only moves around
const isEditKey = (event) =>
  (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) ||
  event.key === 'Backspace' ||
  event.key === 'Delete' ||
  ((event.ctrlKey || event.metaKey) && ['v', 'x'].includes(event.key.toLowerCase()));

//   onSubmit(payment): called only when every field is complete. May be async; the form shows a
//     loading state until it settles. payment is one of:
//       { stripe, card, name }              a new card: card is Stripe's number element
//       { stripe, savedCardId, cvc, name }  a saved card: cvc is Stripe's security-code element
//   submitLabel   submitDisabled   summary (under the card)   notice (above the fields)
//   savedCards: [{ id, brand, last4, holderName, expMonth, expYear, expired }]
//   savedCardsStatus: 'loading' | 'ready' | 'error'
export function StripeCardForm({
  onSubmit,
  submitLabel = 'Pay',
  submitDisabled = false,
  summary,
  notice,
  savedCards,
  savedCardsStatus = 'ready',
}) {
  const stripe = useStripe();
  const elements = useElements();
  const [name, setName] = useState('');
  const [fields, setFields] = useState({ number: EMPTY_FIELD, expiry: EMPTY_FIELD, cvv: EMPTY_FIELD });
  // The latest field states, for the blur handlers (Stripe's change and blur events arrive separately)
  const latest = useRef(fields);
  // Stripe styles the text inside its frames; read once from the design tokens
  const [style] = useState(cardElementStyle);
  const [brand, setBrand] = useState('unknown');
  const [focused, setFocused] = useState(null);
  const [errors, setErrors] = useState(NO_ERRORS);
  const [submitting, setSubmitting] = useState(false);
  // One of the card designs, picked once per form; a saved card brings its own
  const [background] = useState(() => Math.floor(Math.random() * CARD_BACKGROUNDS));
  // The saved card picked, or null for a new card
  const [savedId, setSavedId] = useState(null);
  const savedIndex = savedCards?.findIndex((card) => card.id === savedId) ?? -1;
  const saved = savedIndex >= 0 ? savedCards[savedIndex] : null;
  // The Stripe field to focus as soon as Stripe has mounted it (after switching to a new card)
  const focusWhenReady = useRef(null);
  const inputs = { name: useRef(null), number: useRef(null), expiry: useRef(null) };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const shownBrand = saved ? saved.brand : brand;

  // Clicking a part of the card, a label or a field: the field takes focus. A saved card's number and
  // expiry are shown in our own fields, everything else typed is Stripe's or the name input.
  const focusField = (field) => {
    if (field === 'name' || (saved && field !== 'cvv')) inputs[field].current?.focus();
    else elements?.getElement(ELEMENTS[field])?.focus();
  };

  // Stripe reports each field's state as it changes
  const changed = (field) => (event) => {
    latest.current = {
      ...latest.current,
      [field]: {
        empty: event.empty,
        complete: event.complete,
        code: event.error?.code ?? null,
        message: event.error?.message ?? null,
      },
    };
    setFields(latest.current);
    if (field === 'number') setBrand(BRANDS[event.brand] ?? 'unknown');
    // A message about what was typed before is out of date; the field is checked again on blur
    setErrors((current) => (current[field] ? { ...current, [field]: null } : current));
  };

  // Validation happens when a field is left and on submit, not on every keystroke
  const focus = (field) => () => setFocused(field);
  const blur = (field) => () => {
    setFocused((current) => (current === field ? null : current));
    const found =
      field === 'name'
        ? name.trim()
          ? null
          : 'Enter the name on the card'
        : fieldMessage(field, latest.current[field], shownBrand);
    setErrors((current) => (current[field] === found ? current : { ...current, [field]: found }));
  };

  const problems = () => ({
    number: saved ? null : fieldMessage('number', fields.number, brand),
    name: name.trim() ? null : 'Enter the name on the card',
    expiry: saved
      ? saved.expired
        ? 'This card has expired. Pick another card.'
        : null
      : fieldMessage('expiry', fields.expiry, brand),
    cvv: fieldMessage('cvv', fields.cvv, shownBrand),
  });

  // A saved card fills in everything but the security code, which is typed next
  const pickSaved = (card, index, { byPointer = true } = {}) => {
    setSavedId(card.id);
    setName(card.holderName);
    setErrors(NO_ERRORS);
    if (byPointer) focusField('cvv');
  };

  // Stripe mounts empty number and expiry fields for a new card
  const resetTypedCard = () => {
    setBrand('unknown');
    latest.current = { ...latest.current, number: EMPTY_FIELD, expiry: EMPTY_FIELD };
    setFields(latest.current);
  };

  // "Use a new card": everything starts empty
  const pickNewCard = ({ byPointer = true } = {}) => {
    setSavedId(null);
    setName('');
    setErrors(NO_ERRORS);
    resetTypedCard();
    focusWhenReady.current = byPointer ? 'number' : null;
  };

  // Changing a saved card's number or expiry makes it a new card, typed in Stripe's field; the name stays
  const startNewCard = (field) => {
    setSavedId(null);
    setErrors((current) => ({ ...current, number: null, expiry: null }));
    resetTypedCard();
    focusWhenReady.current = field;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!stripe || !elements || submitting || submitDisabled) return;
    const found = problems();
    setErrors(found);
    const firstInvalid = ['number', 'name', 'expiry', 'cvv'].find((field) => found[field]);
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit?.(
        saved
          ? { stripe, savedCardId: saved.id, cvc: elements.getElement(CardCvcElement), name: name.trim() }
          : { stripe, card: elements.getElement(CardNumberElement), name: name.trim() }
      );
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  };

  const busy = submitting || submitDisabled;
  const cvvStars = fields.cvv.complete ? '•'.repeat(getCvvLength(shownBrand)) : '';
  // The picture on the card: a saved card as it was saved (with the name as typed); otherwise stars
  // for what Stripe holds
  const preview = saved
    ? { number: '', name, month: saved.expMonth, year: saved.expYear, cvv: cvvStars }
    : {
        number: '',
        name,
        month: fields.expiry.complete ? '••' : '',
        year: fields.expiry.complete ? '20••' : '',
        cvv: cvvStars,
      };

  const fieldError = (field) =>
    errors[field] && (
      <p className="field-error" role="alert">
        <Icon name="alert" size={14} />
        {errors[field]}
      </p>
    );

  // One of Stripe's hosted fields, in our field markup
  const stripeField = (field, label, extra = {}) => {
    const Element = ELEMENTS[field];
    return (
      <div className={`field${errors[field] ? ' field-has-error' : ''}`}>
        <span className="field-label" onClick={() => focusField(field)}>
          {label}
        </span>
        <Element
          className={`input pc-stripe-input${busy ? ' is-disabled' : ''}`}
          options={{ style, disabled: busy, ...extra }}
          onChange={changed(field)}
          onFocus={focus(field)}
          onBlur={blur(field)}
          onReady={(element) => {
            if (focusWhenReady.current === field) {
              focusWhenReady.current = null;
              element.focus();
            }
          }}
        />
        {fieldError(field)}
      </div>
    );
  };

  // A saved card's number or expiry, in the field it fills. Typing in it starts a new card there.
  const savedField = (field, label, value) => (
    <Field label={label} error={errors[field]}>
      <Input
        ref={inputs[field]}
        value={value}
        readOnly
        onFocus={focus(field)}
        onBlur={() => setFocused((current) => (current === field ? null : current))}
        onKeyDown={(event) => {
          if (!isEditKey(event)) return;
          event.preventDefault();
          startNewCard(field);
        }}
        disabled={busy}
        autoComplete="off"
        data-testid={`saved-${field}`}
      />
    </Field>
  );

  return (
    <div className="pc-layout">
      <div className="pc-stage">
        <CardPreview
          data={preview}
          focused={focused}
          brand={shownBrand}
          background={saved ? savedCardDesign(savedIndex) : background}
          numberChars={saved ? savedNumberChars(saved.brand, saved.last4) : numberChars(fields.number, brand)}
          onFieldClick={focusField}
        />
        {summary}
      </div>

      <form className="pc-form" onSubmit={submit} noValidate aria-busy={submitting || undefined} data-testid="gateway-form">
        <div className="pc-form-inner">
          {notice}

          {(savedCards || savedCardsStatus !== 'ready') && (
            <SavedCards
              cards={savedCards}
              status={savedCardsStatus}
              selectedId={saved?.id ?? null}
              onSelect={pickSaved}
              onNewCard={pickNewCard}
              disabled={busy}
            />
          )}

          {saved
            ? savedField('number', 'Card number', savedNumberText(saved.brand, saved.last4))
            : stripeField('number', 'Card number', { showIcon: false, disableLink: true, placeholder: '1234 5678 9012 3456' })}

          <Field label="Card holder" error={errors.name}>
            <Input
              ref={inputs.name}
              value={name}
              onChange={(event) => {
                setName(cleanName(event.target.value).toUpperCase().slice(0, 26));
                setErrors((current) => (current.name ? { ...current, name: null } : current));
              }}
              onFocus={focus('name')}
              onBlur={blur('name')}
              maxLength={26}
              autoComplete="off"
              placeholder="Name as printed on the card"
              disabled={busy}
              data-testid="card-name-input"
            />
          </Field>

          <div className="pc-row">
            {saved
              ? savedField('expiry', 'Expiry date', `${saved.expMonth} / ${saved.expYear.slice(-2)}`)
              : stripeField('expiry', 'Expiry date')}
            {stripeField('cvv', 'CVV', { placeholder: '•'.repeat(getCvvLength(shownBrand)) })}
          </div>

          <Button
            type="submit"
            variant="primary"
            className="pc-submit"
            loading={submitting}
            disabled={!stripe || !elements || submitDisabled}
            data-testid="gateway-pay"
          >
            {submitting ? 'Processing…' : submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
