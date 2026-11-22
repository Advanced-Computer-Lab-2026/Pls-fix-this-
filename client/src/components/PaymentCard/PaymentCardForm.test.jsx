import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PaymentCardForm } from './PaymentCardForm.jsx';

afterEach(cleanup);

const card = () => screen.getByTestId('card-preview');
const numberOnCard = () => screen.getByTestId('card-number-display').dataset.value;
const type = (testId, value) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

// Opens a themed dropdown and clicks one of its options
function choose(testId, value) {
  fireEvent.click(screen.getByTestId(testId));
  const list = screen.getByTestId(`${testId}-list`);
  fireEvent.click(list.querySelector(`[data-value="${value}"]`));
}

function fillValidCard() {
  type('card-number-input', '4111 1111 1111 1111');
  type('card-name-input', 'Sara Ali');
  choose('card-year-select', String(new Date().getFullYear() + 2));
  choose('card-month-select', '08');
  type('card-cvv-input', '123');
}

describe('PaymentCardForm', () => {
  it('flips the card to its back while the CVV is focused, and back when it is left', () => {
    render(<PaymentCardForm />);
    expect(card().dataset.flipped).toBe('false');
    expect(card().classList.contains('is-flipped')).toBe(false);

    fireEvent.focus(screen.getByTestId('card-cvv-input'));
    expect(card().dataset.flipped).toBe('true');
    expect(card().classList.contains('is-flipped')).toBe(true);

    // The back shows one star per digit, never the digits
    type('card-cvv-input', '123');
    expect(screen.getByTestId('card-cvv-display').textContent).toBe('***');

    fireEvent.blur(screen.getByTestId('card-cvv-input'));
    expect(card().dataset.flipped).toBe('false');
  });

  it('does not flip for the other fields, and highlights the focused part of the card', () => {
    render(<PaymentCardForm />);
    const box = screen.getByTestId('card-focus-box');
    expect(box.classList.contains('is-active')).toBe(false);

    for (const field of ['card-number-input', 'card-name-input', 'card-month-select', 'card-year-select']) {
      fireEvent.focus(screen.getByTestId(field));
      expect(card().dataset.flipped).toBe('false');
      expect(box.classList.contains('is-active')).toBe(true);
      fireEvent.blur(screen.getByTestId(field));
    }
    expect(box.classList.contains('is-active')).toBe(false);
  });

  it('formats a Visa in the input and masks the middle digits on the card', () => {
    render(<PaymentCardForm />);
    expect(numberOnCard()).toBe('#### #### #### ####');

    type('card-number-input', '4111111111111111');
    expect(screen.getByTestId('card-number-input').value).toBe('4111 1111 1111 1111');
    expect(numberOnCard()).toBe('4111 **** **** 1111');
    for (const logo of screen.getAllByTestId('card-brand')) expect(logo.dataset.brand).toBe('visa');
  });

  it('switches to the Amex mask and a 4-digit CVV', () => {
    render(<PaymentCardForm />);
    type('card-number-input', '378282246310005');
    expect(screen.getByTestId('card-number-input').value).toBe('3782 822463 10005');
    expect(numberOnCard()).toBe('3782 ****** *0005');
    expect(screen.getAllByTestId('card-brand')[0].dataset.brand).toBe('amex');
    expect(screen.getByTestId('card-cvv-input').maxLength).toBe(4);

    type('card-cvv-input', '12345');
    expect(screen.getByTestId('card-cvv-input').value).toBe('1234');
  });

  it('keeps the card graphic out of the accessibility tree and labels every input', () => {
    render(<PaymentCardForm />);
    expect(card().closest('[aria-hidden="true"]')).not.toBeNull();
    for (const label of ['Card number', 'Card holder', 'Expiry month', 'Expiry year', 'CVV']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
  });

  it('reports a Luhn-invalid number when the field is left, as text linked to the input', () => {
    render(<PaymentCardForm />);
    const input = screen.getByTestId('card-number-input');
    type('card-number-input', '4111111111111112');
    // Not while typing
    expect(screen.queryByText('This card number is not valid')).toBeNull();

    fireEvent.blur(input);
    const message = screen.getByText('This card number is not valid');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(message.closest('p').id);
  });

  it('does not submit an invalid card, and says what is wrong with every field', () => {
    const onSubmit = vi.fn();
    render(<PaymentCardForm onSubmit={onSubmit} />);
    fireEvent.click(screen.getByTestId('card-submit'));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter the card number')).toBeTruthy();
    expect(screen.getByText('Enter the name on the card')).toBeTruthy();
    expect(screen.getByText('Choose the expiry month and year')).toBeTruthy();
    expect(screen.getByText('Enter the 3-digit security code')).toBeTruthy();
  });

  it('cannot pick a month of this year that has already passed', () => {
    render(<PaymentCardForm />);
    const now = new Date();
    choose('card-year-select', String(now.getFullYear()));
    fireEvent.click(screen.getByTestId('card-month-select'));
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(12);
    for (const option of options) {
      const past = Number(option.dataset.value) < now.getMonth() + 1;
      expect(option.getAttribute('aria-disabled') === 'true', `month ${option.dataset.value}`).toBe(past);
    }

    // Clicking a past month does nothing
    if (now.getMonth() > 0) {
      fireEvent.click(options[0]);
      expect(screen.getByTestId('card-month-select').dataset.value).toBe('');
    }
  });

  it('opens the expiry dropdowns as themed listboxes with the keyboard, like a native select', () => {
    render(<PaymentCardForm />);
    const month = screen.getByTestId('card-month-select');
    expect(month.getAttribute('role')).toBe('combobox');
    expect(month.getAttribute('aria-expanded')).toBe('false');
    expect(month.textContent).toBe('Month');

    fireEvent.keyDown(month, { key: 'ArrowDown' });
    expect(month.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('listbox')).toBeTruthy();
    // Each month shows its name beside the number
    expect(screen.getAllByRole('option')[7].textContent).toBe('08August');

    // Escape closes only the list, and stops there so a dialog around it stays open
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    fireEvent.keyDown(month, { key: 'Escape' });
    document.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
    expect(month.getAttribute('aria-expanded')).toBe('false');

    // Typing "1", "2" on the closed control picks December straight away
    fireEvent.keyDown(month, { key: '1' });
    fireEvent.keyDown(month, { key: '2' });
    expect(month.dataset.value).toBe('12');
    expect(month.textContent).toBe('12');

    // Open on the chosen one, move up, pick with Enter
    fireEvent.keyDown(month, { key: 'Enter' });
    expect(month.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[11].id);
    fireEvent.keyDown(month, { key: 'ArrowUp' });
    fireEvent.keyDown(month, { key: 'Enter' });
    expect(month.dataset.value).toBe('11');
    expect(month.getAttribute('aria-expanded')).toBe('false');

    // The card shows it
    expect(screen.getByTestId('card-preview').textContent).toContain('11');
  });

  it('does not mark any field as a card field for the browser, so it shows no autofill prompt or warning', () => {
    // Chrome warns "Automatic payment methods filling is disabled…" on cc-* fields served over http;
    // saved cards fill the form instead
    const { container } = render(<PaymentCardForm />);
    for (const field of container.querySelectorAll('input, select')) {
      expect(field.getAttribute('autocomplete') ?? 'off').not.toMatch(/^cc-/);
    }
    expect(container.querySelectorAll('select.pc-select-native')).toHaveLength(0);
    for (const testId of ['card-number-input', 'card-name-input', 'card-cvv-input']) {
      expect(screen.getByTestId(testId).getAttribute('autocomplete')).toBe('off');
    }
  });

  it('submits a valid card as digits only, then clears the form', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true);
    render(<PaymentCardForm onSubmit={onSubmit} />);
    fillValidCard();
    fireEvent.click(screen.getByTestId('card-submit'));

    await waitFor(() => expect(screen.getByTestId('card-number-input').value).toBe(''));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      number: '4111111111111111',
      name: 'Sara Ali',
      month: '08',
      year: String(new Date().getFullYear() + 2),
      cvv: '123',
    });
    expect(screen.getByTestId('card-name-input').value).toBe('');
    expect(screen.getByTestId('card-cvv-input').value).toBe('');
    expect(numberOnCard()).toBe('#### #### #### ####');
  });

  it('keeps the card when the submit handler answers false (e.g. the card was declined)', async () => {
    const onSubmit = vi.fn().mockResolvedValue(false);
    render(<PaymentCardForm onSubmit={onSubmit} />);
    fillValidCard();
    fireEvent.click(screen.getByTestId('card-submit'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('card-submit').disabled).toBe(false));
    expect(screen.getByTestId('card-number-input').value).toBe('4111 1111 1111 1111');
  });

  it('never logs or stores what is typed', async () => {
    const logs = ['log', 'info', 'warn', 'error', 'debug'].map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<PaymentCardForm onSubmit={vi.fn().mockResolvedValue(false)} />);
    fillValidCard();
    fireEvent.click(screen.getByTestId('card-submit'));
    await waitFor(() => expect(screen.getByTestId('card-submit').disabled).toBe(false));

    for (const log of logs) expect(log).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    vi.restoreAllMocks();
  });
});

describe('PaymentCardForm: saved cards', () => {
  const thisYear = new Date().getFullYear();
  const SAVED = [
    { id: 'c1', brand: 'visa', number: '4242424242424242', last4: '4242', holderName: 'SARA ALI', expMonth: '08', expYear: String(thisYear + 3), expired: false },
    { id: 'c2', brand: 'mastercard', number: '5555555555554444', last4: '4444', holderName: 'SARA ALI', expMonth: '03', expYear: String(thisYear - 1), expired: true },
  ];
  const value = (testId) => screen.getByTestId(testId).value;
  const shown = (testId) => screen.getByTestId(testId).textContent;
  const pick = (index) => {
    const row = screen.getAllByTestId('saved-card')[index];
    fireEvent.pointerDown(row);
    fireEvent.click(row.querySelector('input'));
  };

  it('lists the saved cards with the last four digits, holder and expiry, and marks an expired one', () => {
    render(<PaymentCardForm savedCards={SAVED} />);
    const rows = screen.getAllByTestId('saved-card');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Visa •••• 4242');
    expect(rows[0].textContent).toContain('SARA ALI');
    expect(rows[0].textContent).toContain(`Expires 08/${String(thisYear + 3).slice(-2)}`);
    expect(rows[1].textContent).toContain(`Expired 03/${String(thisYear - 1).slice(-2)}`);
    expect(rows[1].classList.contains('is-expired')).toBe(true);
    // The full number is never listed
    expect(screen.getByTestId('saved-cards').textContent).not.toContain('4242424242424242');
    expect(screen.getByTestId('saved-card-new').querySelector('input').checked).toBe(true);
  });

  it('picking a card fills in everything but the CVV and moves to the CVV', () => {
    render(<PaymentCardForm savedCards={SAVED} />);
    pick(0);
    expect(value('card-number-input')).toBe('4242 4242 4242 4242');
    expect(value('card-name-input')).toBe('SARA ALI');
    expect(shown('card-month-select')).toContain('08');
    expect(shown('card-year-select')).toContain(String(thisYear + 3));
    expect(value('card-cvv-input')).toBe('');
    expect(document.activeElement).toBe(screen.getByTestId('card-cvv-input'));
    expect(screen.getAllByTestId('saved-card')[0].classList.contains('is-selected')).toBe(true);
  });

  it('fills in an expired card too, with its past year, so the server can turn it down', async () => {
    const onSubmit = vi.fn(() => false);
    render(<PaymentCardForm savedCards={SAVED} onSubmit={onSubmit} />);
    pick(1);
    expect(shown('card-year-select')).toContain(String(thisYear - 1));
    type('card-cvv-input', '123');
    fireEvent.click(screen.getByTestId('card-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ number: '5555555555554444', name: 'SARA ALI', month: '03', year: String(thisYear - 1), cvv: '123' });
  });

  it('does not submit a saved card until the CVV is typed', () => {
    const onSubmit = vi.fn();
    render(<PaymentCardForm savedCards={SAVED} onSubmit={onSubmit} />);
    pick(0);
    fireEvent.click(screen.getByTestId('card-submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Enter the 3-digit security code')).toBeTruthy();
  });

  it('changing the number lets go of the saved card; "Use a new card" clears the form', () => {
    render(<PaymentCardForm savedCards={SAVED} />);
    pick(0);
    type('card-number-input', '4111 1111 1111 1111');
    expect(screen.getAllByTestId('saved-card')[0].classList.contains('is-selected')).toBe(false);
    expect(screen.getByTestId('saved-card-new').classList.contains('is-selected')).toBe(true);

    pick(0);
    const fresh = screen.getByTestId('saved-card-new');
    fireEvent.pointerDown(fresh);
    fireEvent.click(fresh.querySelector('input'));
    expect(value('card-number-input')).toBe('');
    expect(value('card-name-input')).toBe('');
    expect(document.activeElement).toBe(screen.getByTestId('card-number-input'));
  });

  it('shows a loading list, and a short note when the cards could not be loaded', () => {
    const { rerender } = render(<PaymentCardForm savedCards={[]} savedCardsStatus="loading" />);
    expect(screen.getByTestId('saved-cards').disabled).toBe(true);
    rerender(<PaymentCardForm savedCards={[]} savedCardsStatus="error" />);
    expect(screen.getByTestId('saved-cards-error').textContent).toContain('could not be loaded');
    // The card can still be typed in
    expect(screen.getByTestId('card-number-input').disabled).toBe(false);
  });
});
