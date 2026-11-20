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

  it('keeps a hidden native select per dropdown so the browser can autofill the expiry', () => {
    const { container } = render(<PaymentCardForm />);
    const natives = container.querySelectorAll('select.pc-select-native');
    expect([...natives].map((select) => select.getAttribute('autocomplete'))).toEqual(['cc-exp-month', 'cc-exp-year']);
    for (const select of natives) {
      expect(select.getAttribute('aria-hidden')).toBe('true');
      expect(select.tabIndex).toBe(-1);
    }

    // An autofill writes into the hidden select; the visible dropdown and the card follow
    const year = String(new Date().getFullYear() + 3);
    fireEvent.change(natives[1], { target: { value: year } });
    fireEvent.change(natives[0], { target: { value: '04' } });
    expect(screen.getByTestId('card-year-select').dataset.value).toBe(year);
    expect(screen.getByTestId('card-month-select').dataset.value).toBe('04');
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
