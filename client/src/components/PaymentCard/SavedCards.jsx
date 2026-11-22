// The cards saved to the student's account, as a list to pick from (one radio group), with "Use a new
// card" last. Picking a card fills in the form with everything but the security code.
//
//   cards: [{ id, brand, number, last4, holderName, expMonth: '08', expYear: '2029', expired }]
//   status: 'loading' | 'ready' | 'error'
//   selectedId: the picked card's id, or null for a new card
//   onSelect(card, index, { byPointer }), onNewCard({ byPointer }): byPointer is false when the
//     pick came from the arrow keys, so the caller should not move focus out of the group
import { useId, useRef } from 'react';
import { Icon, Skeleton } from '../ui';
import { BrandLogo } from './CardArt.jsx';
import { CARD_BACKGROUNDS } from './CardPreview.jsx';
import { BRAND_NAMES } from './cardUtils.js';

// The design a saved card is drawn with, here and on the big card when it is picked
export const savedCardDesign = (index) => index % CARD_BACKGROUNDS;

export function SavedCards({ cards = [], status = 'ready', selectedId = null, onSelect, onNewCard, disabled = false }) {
  const group = useId();
  // Arrow keys move through a radio group and pick as they go; only a click or tap moves on
  const pointer = useRef(false);
  const byPointer = () => {
    const was = pointer.current;
    pointer.current = false;
    return { byPointer: was };
  };
  const pressed = () => {
    pointer.current = true;
  };

  if (status === 'error') {
    return (
      <p className="pc-saved-error" role="status" data-testid="saved-cards-error">
        <Icon name="alert" size={14} />
        Your saved cards could not be loaded. You can still enter a card below.
      </p>
    );
  }
  if (status === 'ready' && cards.length === 0) return null;

  return (
    <fieldset
      className="pc-saved"
      disabled={disabled || status === 'loading'}
      data-testid="saved-cards"
      onKeyDown={() => {
        pointer.current = false;
      }}
    >
      <legend className="pc-saved-title">Saved cards</legend>

      {status === 'loading' ? (
        <div className="pc-saved-list" aria-busy="true" aria-label="Loading saved cards">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} width="100%" height="3.5rem" radius="var(--radius-md)" />
          ))}
        </div>
      ) : (
        <div className="pc-saved-list">
          {cards.map((card, index) => {
            const checked = selectedId === card.id;
            const brandName = BRAND_NAMES[card.brand] ?? BRAND_NAMES.unknown;
            return (
              <label
                key={card.id}
                className={`pc-saved-card${checked ? ' is-selected' : ''}${card.expired ? ' is-expired' : ''}`}
                data-testid="saved-card"
                data-last4={card.last4}
                onPointerDown={pressed}
              >
                <input
                  type="radio"
                  name={group}
                  className="visually-hidden"
                  checked={checked}
                  onChange={() => onSelect?.(card, index, byPointer())}
                />
                <span className={`pc-saved-thumb pc-bg-${savedCardDesign(index)}`} aria-hidden="true">
                  <BrandLogo brand={card.brand} />
                </span>
                <span className="pc-saved-text">
                  <span className="pc-saved-name">
                    {brandName} <span className="tabular">•••• {card.last4}</span>
                  </span>
                  <span className="pc-saved-meta">
                    <span className="pc-saved-holder">{card.holderName}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`tabular${card.expired ? ' pc-saved-expired' : ''}`}>
                      {card.expired ? 'Expired' : 'Expires'} {card.expMonth}/{card.expYear.slice(-2)}
                    </span>
                  </span>
                </span>
                <span className="pc-saved-radio" aria-hidden="true">
                  <Icon name="check" size={12} />
                </span>
              </label>
            );
          })}

          <label
            className={`pc-saved-card pc-saved-new${selectedId === null ? ' is-selected' : ''}`}
            data-testid="saved-card-new"
            onPointerDown={pressed}
          >
            <input
              type="radio"
              name={group}
              className="visually-hidden"
              checked={selectedId === null}
              onChange={() => onNewCard?.(byPointer())}
            />
            <span className="pc-saved-thumb pc-saved-thumb-new" aria-hidden="true">
              <Icon name="plus" size={16} />
            </span>
            <span className="pc-saved-text">
              <span className="pc-saved-name">Use a new card</span>
              <span className="pc-saved-meta">Enter the card details yourself</span>
            </span>
            <span className="pc-saved-radio" aria-hidden="true">
              <Icon name="check" size={12} />
            </span>
          </label>
        </div>
      )}
    </fieldset>
  );
}
