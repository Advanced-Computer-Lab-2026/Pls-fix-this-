import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { FilterMenu } from './Toolbar.jsx';

afterEach(cleanup);

const OPTIONS = [
  { value: 'extra-hours-payment', label: 'Extra-hours payments (2)' },
  { value: 'deferred-charge', label: 'Deferred charges (1)' },
];

// On its own: inside FilterChips the filter row reads a filter's props and draws its own buttons
function Harness({ onChange = () => {}, initial = '' }) {
  const [value, setValue] = useState(initial);
  return (
    <FilterMenu
      label="Type"
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
      options={OPTIONS}
      anyLabel="All records (3)"
      testId="type"
    />
  );
}

const chip = () => screen.getByTestId('type');
const list = () => screen.queryByTestId('type-list');
const optionTexts = () => [...list().querySelectorAll('[role="option"]')].map((o) => o.textContent);

describe('FilterMenu', () => {
  it('opens its own list (not a native select) with the "all" choice first and the current one marked', () => {
    render(<Harness />);
    expect(document.querySelector('select')).toBeNull();
    expect(list()).toBeNull();
    fireEvent.click(chip());
    expect(chip().getAttribute('aria-expanded')).toBe('true');
    expect(optionTexts()).toEqual(['All records (3)', 'Extra-hours payments (2)', 'Deferred charges (1)']);
    expect(list().querySelector('[aria-selected="true"]').textContent).toBe('All records (3)');
    // Drawn on the page body, so a panel cannot clip it
    expect(list().parentElement).toBe(document.body);
  });

  it('picking an option sets the filter, closes the list and shows the value on the chip', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(chip());
    fireEvent.click(list().querySelector('[data-value="deferred-charge"]'));
    expect(onChange).toHaveBeenCalledWith('deferred-charge');
    expect(list()).toBeNull();
    expect(chip().getAttribute('aria-label')).toBe('Type: Deferred charges (1)');
    expect(chip().closest('.filter-chip').classList.contains('is-set')).toBe(true);
  });

  it('works from the keyboard: arrows move, Enter picks, Escape closes', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(chip(), { key: 'ArrowDown' });
    expect(list()).not.toBeNull();
    fireEvent.keyDown(chip(), { key: 'ArrowDown' });
    expect(chip().getAttribute('aria-activedescendant')).toBe(list().querySelectorAll('[role="option"]')[1].id);
    fireEvent.keyDown(chip(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('extra-hours-payment');

    fireEvent.keyDown(chip(), { key: 'Enter' });
    expect(list()).not.toBeNull();
    fireEvent.keyDown(chip(), { key: 'Escape' });
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(chip());
  });

  it('the × clears the filter, and a press outside closes the list', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial="deferred-charge" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Type filter' }));
    expect(onChange).toHaveBeenCalledWith('');
    expect(chip().closest('.filter-chip').classList.contains('is-set')).toBe(false);

    fireEvent.click(chip());
    fireEvent.pointerDown(document.body);
    expect(list()).toBeNull();
  });
});
