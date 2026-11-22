// The first step of a top-up: how much. The amount is then fixed and handed to the card gateway.
import { useState } from 'react';
import { Dialog, Field, Input } from '../../components/ui';
import { formatMoney } from '../../lib/format.js';
import { TOP_UP_PRESETS, parseTopUpAmount } from './walletFormat.js';

export function TopUpDialog({ open, currency = 'EGP', onClose, onContinue }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);

  // Starts empty every time it opens
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setText('');
      setError(null);
    }
  }

  const { amount } = parseTopUpAmount(text);

  const submit = () => {
    const parsed = parseTopUpAmount(text);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    onContinue(parsed.amount);
  };

  return (
    <Dialog
      open={open}
      title="Top up your wallet"
      description="Choose how much to add. You will pay by card on the next step."
      onClose={onClose}
      onSubmit={submit}
      submitLabel={amount ? `Continue with ${formatMoney(amount, currency)}` : 'Continue'}
      submitVariant="primary"
    >
      <div className="topup-presets" role="group" aria-label="Suggested amounts">
        {TOP_UP_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`chip${amount === preset ? ' is-on' : ''}`}
            aria-pressed={amount === preset}
            onClick={() => {
              setText(String(preset / 100));
              setError(null);
            }}
            data-testid={`topup-preset-${preset / 100}`}
          >
            {currency} {(preset / 100).toLocaleString('en-US')}
          </button>
        ))}
      </div>
      <div className="topup-amount">
        <Field label={`Amount (${currency})`} error={error}>
          <Input
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Between 10 and 20,000"
            data-testid="topup-amount-input"
          />
        </Field>
      </div>
    </Dialog>
  );
}
