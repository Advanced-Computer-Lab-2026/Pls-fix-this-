// The card-entry form: a virtual card that fills in, highlights and flips as the inputs beside it
// are used. This component owns the card data.
//
// SECURITY: the card data lives only in this component's state. It is never logged, never written
// to localStorage / sessionStorage / cookies, and leaves only through onSubmit. It is cleared after
// a successful submit and is gone when the component unmounts.
//
// PCI NOTE: a page that collects raw card numbers in its own inputs and sends them to a server, as
// the sandbox gateway does, is in the heaviest PCI DSS scope (SAQ D). That is fine for the sandbox
// bank; for a real gateway, drive <CardPreview> from the provider's hosted fields instead (see README.md).
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Field, Icon, Input } from '../ui';
import { CardPreview, CARD_BACKGROUNDS } from './CardPreview.jsx';
import { CardSelect } from './CardSelect.jsx';
import { SavedCards, savedCardDesign } from './SavedCards.jsx';
import {
  MONTHS,
  cleanName,
  detectBrand,
  expiryYears,
  formatCardNumber,
  getCvvLength,
  getMask,
  getNumberLength,
  isMonthPast,
  onlyDigits,
  validateCard,
} from './cardUtils.js';
import './paymentCard.css';

const MONTH_NAMES = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long' }).format(new Date(2000, i, 1))
);

const EMPTY_CARD = { number: '', name: '', month: '', year: '', cvv: '' };
const NO_ERRORS = { number: null, name: null, expiry: null, cvv: null };

//   onSubmit(card): called only with a valid card: { number (digits only), name, month, year, cvv }.
//     May be async; the form shows a loading state until it settles. Return false to keep the
//     entered card (e.g. it was declined); anything else clears the form.
//   submitLabel: the button's text, e.g. "Pay EGP 250.00"
//   submitDisabled: blocks paying (not typing) while the caller is not ready
//   summary: shown under the card (what is being paid)   notice: shown above the fields
//   savedCards: [{ id, brand, number, last4, holderName, expMonth, expYear, expired }] listed above
//     the fields; picking one fills in everything but the CVV
//   savedCardsStatus: 'loading' | 'ready' | 'error'
export function PaymentCardForm({
  onSubmit,
  submitLabel = 'Pay',
  submitDisabled = false,
  summary,
  notice,
  savedCards,
  savedCardsStatus = 'ready',
}) {
  const [card, setCard] = useState(EMPTY_CARD);
  const [focused, setFocused] = useState(null);
  const [errors, setErrors] = useState(NO_ERRORS);
  const [submitting, setSubmitting] = useState(false);
  // One of the card designs, picked once per form; a saved card brings its own
  const [background, setBackground] = useState(() => Math.floor(Math.random() * CARD_BACKGROUNDS));
  // The saved card picked last. It stays selected while the number on the form is still its number.
  const [savedId, setSavedId] = useState(null);
  const selectedSaved = savedCards?.find((saved) => saved.id === savedId && saved.number === card.number) ?? null;

  const inputs = { number: useRef(null), name: useRef(null), expiry: useRef(null), cvv: useRef(null) };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const expiryId = useId();
  // A saved card's year is offered even when it has passed: the server decides whether it expired
  const yearOptions = useMemo(() => {
    const years = expiryYears();
    if (/^\d{4}$/.test(card.year) && !years.includes(card.year)) years.unshift(card.year);
    return years.map((year) => ({ value: year, label: year }));
  }, [card.year]);
  // Past months of the current year cannot be picked
  const monthOptions = MONTHS.map((month, index) => ({
    value: month,
    label: month,
    hint: MONTH_NAMES[index],
    disabled: isMonthPast(month, card.year),
  }));
  const brand = detectBrand(card.number);
  const cvvLength = getCvvLength(brand);

  const update = (changes, field) => {
    setCard((current) => ({ ...current, ...changes }));
    // A message about what was typed before is out of date; the field is checked again on blur
    setErrors((current) => (current[field] ? { ...current, [field]: null } : current));
  };

  const changeNumber = (value) => {
    const digits = onlyDigits(value);
    const next = digits.slice(0, getNumberLength(detectBrand(digits)));
    // The security code is one digit longer on Amex; drop the extra digit if the brand changed
    const cvv = card.cvv.slice(0, getCvvLength(detectBrand(next)));
    update({ number: next, cvv }, 'number');
  };

  const changeYear = (year) => {
    // Picking this year can leave a month that has already passed selected
    update({ year, month: isMonthPast(card.month, year) ? '' : card.month }, 'expiry');
  };

  // Validation happens when a field is left and on submit, not on every keystroke
  const focus = (field) => () => setFocused(field);
  const blur = (field) => () => {
    setFocused((current) => (current === field ? null : current));
    // Leaving the month before the year is picked is not a mistake yet
    if (field === 'expiry' && !(card.month && card.year)) return;
    const found = validateCard(card)[field];
    setErrors((current) => (current[field] === found ? current : { ...current, [field]: found }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitting || submitDisabled) return;
    const found = validateCard(card);
    setErrors(found);
    const firstInvalid = Object.keys(found).find((field) => found[field]);
    if (firstInvalid) {
      inputs[firstInvalid].current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmit?.({ ...card });
      if (result !== false && mounted.current) {
        setCard(EMPTY_CARD);
        setErrors(NO_ERRORS);
      }
    } finally {
      if (mounted.current) setSubmitting(false);
    }
  };

  // Everything but the security code comes from the saved card; the student types the CVV
  const pickSaved = (saved, index, { byPointer = true } = {}) => {
    setSavedId(saved.id);
    setCard({ number: saved.number, name: saved.holderName, month: saved.expMonth, year: saved.expYear, cvv: '' });
    setErrors(NO_ERRORS);
    setBackground(savedCardDesign(index));
    if (byPointer) inputs.cvv.current?.focus();
  };

  const pickNewCard = ({ byPointer = true } = {}) => {
    setSavedId(null);
    setCard(EMPTY_CARD);
    setErrors(NO_ERRORS);
    if (byPointer) inputs.number.current?.focus();
  };

  return (
    <div className="pc-layout">
      <div className="pc-stage">
        <CardPreview
          data={card}
          focused={focused}
          brand={brand}
          background={background}
          onFieldClick={(field) => inputs[field].current?.focus()}
        />
        {summary}
      </div>

      <form className="pc-form" onSubmit={submit} noValidate aria-busy={submitting || undefined}>
        <div className="pc-form-inner">
          {notice}

          {(savedCards || savedCardsStatus !== 'ready') && (
            <SavedCards
              cards={savedCards}
              status={savedCardsStatus}
              selectedId={selectedSaved?.id ?? null}
              onSelect={pickSaved}
              onNewCard={pickNewCard}
              disabled={submitting}
            />
          )}

          <Field label="Card number" error={errors.number}>
            <Input
              ref={inputs.number}
              value={formatCardNumber(card.number, brand)}
              onChange={(event) => changeNumber(event.target.value)}
              onFocus={focus('number')}
              onBlur={blur('number')}
              maxLength={getMask(brand).length}
              inputMode="numeric"
              autoComplete="off"
              placeholder="1234 5678 9012 3456"
              disabled={submitting}
              data-testid="card-number-input"
            />
          </Field>

          <Field label="Card holder" error={errors.name}>
            <Input
              ref={inputs.name}
              value={card.name}
              onChange={(event) => update({ name: cleanName(event.target.value) }, 'name')}
              onFocus={focus('name')}
              onBlur={blur('name')}
              maxLength={26}
              autoComplete="off"
              placeholder="Name as printed on the card"
              disabled={submitting}
              data-testid="card-name-input"
            />
          </Field>

          <div className="pc-row">
            <div
              className={`field${errors.expiry ? ' field-has-error' : ''}`}
              role="group"
              aria-labelledby={`${expiryId}-label`}
            >
              <span className="field-label" id={`${expiryId}-label`}>
                Expiry date
              </span>
              <div className="pc-expiry-selects">
                <label className="visually-hidden" htmlFor={`${expiryId}-month`}>
                  Expiry month
                </label>
                <CardSelect
                  id={`${expiryId}-month`}
                  ref={inputs.expiry}
                  value={card.month}
                  options={monthOptions}
                  placeholder="Month"
                  onChange={(month) => update({ month }, 'expiry')}
                  onFocus={focus('expiry')}
                  onBlur={blur('expiry')}
                  aria-invalid={errors.expiry ? true : undefined}
                  aria-describedby={errors.expiry ? `${expiryId}-error` : undefined}
                  disabled={submitting}
                  data-testid="card-month-select"
                />
                <label className="visually-hidden" htmlFor={`${expiryId}-year`}>
                  Expiry year
                </label>
                <CardSelect
                  id={`${expiryId}-year`}
                  value={card.year}
                  options={yearOptions}
                  placeholder="Year"
                  onChange={changeYear}
                  onFocus={focus('expiry')}
                  onBlur={blur('expiry')}
                  aria-invalid={errors.expiry ? true : undefined}
                  aria-describedby={errors.expiry ? `${expiryId}-error` : undefined}
                  disabled={submitting}
                  data-testid="card-year-select"
                />
              </div>
              {errors.expiry && (
                <p className="field-error" id={`${expiryId}-error`} role="alert">
                  <Icon name="alert" size={14} />
                  {errors.expiry}
                </p>
              )}
            </div>

            <Field label="CVV" error={errors.cvv}>
              <Input
                ref={inputs.cvv}
                value={card.cvv}
                onChange={(event) => update({ cvv: onlyDigits(event.target.value).slice(0, cvvLength) }, 'cvv')}
                onFocus={focus('cvv')}
                onBlur={blur('cvv')}
                maxLength={cvvLength}
                inputMode="numeric"
                autoComplete="off"
                placeholder={'•'.repeat(cvvLength)}
                disabled={submitting}
                data-testid="card-cvv-input"
              />
            </Field>
          </div>

          <Button
            type="submit"
            variant="primary"
            className="pc-submit"
            loading={submitting}
            disabled={submitDisabled}
            data-testid="card-submit"
          >
            {submitting ? 'Processing…' : submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}
