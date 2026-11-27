// The tutorial group's number as a pill in a title: "L2/T1 ✎ Change". Clicking it opens a small box
// to type the number (or pick one of the next free ones); Enter saves, Escape or a click outside cancels.
//   lectureNum: the lecture group's number (the "L2" part)
//   value / onChange: the tutorial number, as a string
//   taken: the tutorial numbers this lecture group already has
import { useEffect, useRef, useState } from 'react';
import { Button, Icon, Input } from '../../components/ui';

export function TutorialNumberPicker({ lectureNum, value, taken = [], onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const rootRef = useRef(null);
  const inputWrapRef = useRef(null);

  const n = Number(draft);
  const isTaken = taken.includes(n);
  const valid = Number.isInteger(n) && n >= 1 && !isTaken;
  // the next four numbers nobody uses yet, as quick picks
  const free = [];
  for (let i = 1; free.length < 4 && i < 100; i += 1) if (!taken.includes(i)) free.push(i);

  function openBox() {
    setDraft(value);
    setOpen(true);
  }
  function save() {
    if (!valid) return;
    onChange(String(n));
    setOpen(false);
  }

  // a click outside closes it without saving; focus goes into the number when it opens
  useEffect(() => {
    if (!open) return undefined;
    inputWrapRef.current?.querySelector('input')?.select();
    const onDown = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <span className="tg-picker" ref={rootRef}>
      <button
        type="button"
        className="tg-picker-pill"
        onClick={() => (open ? setOpen(false) : openBox())}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span className="tg-picker-name tabular">
          L{lectureNum ?? '?'}/T{value || '?'}
        </span>
        <span className="tg-picker-change" aria-hidden="true">
          <Icon name="edit" size={13} />
        </span>
        <span className="visually-hidden">Change the tutorial group number</span>
      </button>

      {open && (
        <div
          className="tg-picker-box"
          role="dialog"
          aria-label="Tutorial group number"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <div className="tg-picker-row" ref={inputWrapRef}>
            <span className="tg-picker-label">Tutorial group number</span>
            {/* a plain text box (no − / + buttons) that only keeps digits */}
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-label="Tutorial group number"
              placeholder="e.g. 4"
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
            />
          </div>
          <p className={`tg-picker-hint text-footnote${isTaken ? ' is-error' : ''}`}>
            {isTaken ? `L${lectureNum}/T${n} already exists` : `This will be L${lectureNum}/T${draft || '?'}`}
          </p>
          {free.length > 0 && (
            <div className="tg-picker-free" aria-label="Free numbers">
              <span className="text-footnote text-secondary">Free:</span>
              {free.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`tg-picker-chip tabular${Number(draft) === f ? ' is-on' : ''}`}
                  onClick={() => setDraft(String(f))}
                >
                  T{f}
                </button>
              ))}
            </div>
          )}
          <div className="tg-picker-actions">
            <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={save} disabled={!valid}>
              Save
            </Button>
          </div>
        </div>
      )}
    </span>
  );
}
