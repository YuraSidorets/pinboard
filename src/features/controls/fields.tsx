/**
 * Inspector fields with local edit buffers. A field never mutates the document
 * while the user types or drags a color picker. It commits once on blur, Enter
 * or the native color `change` event. Invalid input shows an error and leaves
 * the document unchanged. Escape restores the committed value.
 */
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { isHexColor } from '@/core';
import type { Result } from '@/core';

type Commit<T> = (value: T) => Result;

function formatNumber(value: number, decimals: number): string {
  const factor = 10 ** decimals;
  return String(Math.round(value * factor) / factor);
}

/** Parse a user-typed number. Returns null when the text is not a finite number. */
export function parseNumberInput(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Normalize a typed hex color to `#RRGGBB`, or null if it is not six hex digits. */
export function normalizeHexInput(text: string): string | null {
  const trimmed = text.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return isHexColor(withHash) ? withHash.toUpperCase() : null;
}

function FieldError(props: { id: string; message: string | null }) {
  if (!props.message) return null;
  return (
    <span id={props.id} className="ctl-field__error" role="alert">
      {props.message}
    </span>
  );
}

export interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  onCommit: Commit<number>;
}

export function NumberField(props: NumberFieldProps) {
  const { label, value, min, max, step = 1, decimals = 0, unit, onCommit } = props;
  const id = useId();
  const errorId = `${id}-error`;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = draft ?? formatNumber(value, decimals);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseNumberInput(draft);
    if (parsed === null) {
      setError(`${label} must be a number.`);
      return;
    }
    if (parsed < min || parsed > max) {
      setError(`${label} must be between ${min} and ${max}.`);
      return;
    }
    if (parsed !== value) {
      const result = onCommit(parsed);
      if (!result.ok) {
        setError(result.error);
        return;
      }
    }
    setDraft(null);
    setError(null);
  };

  const reset = () => {
    setDraft(null);
    setError(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      reset();
    }
  };

  return (
    <div className="ctl-field">
      <label className="ctl-field__label" htmlFor={id}>
        {label}
        {unit ? <span className="ctl-field__unit"> ({unit})</span> : null}
      </label>
      <input
        id={id}
        className="ctl-input ctl-input--number"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            // Arrow keys adjust the buffer only; Enter or blur commits it.
            event.preventDefault();
            const base = parseNumberInput(shown) ?? value;
            const next = Math.min(max, Math.max(min, base + (event.key === 'ArrowUp' ? step : -step)));
            setDraft(formatNumber(next, Math.max(decimals, 0)));
            setError(null);
            return;
          }
          onKeyDown(event);
        }}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}

export interface ColorFieldProps {
  label: string;
  value: string;
  onCommit: Commit<string>;
}

/**
 * Native color picker plus a hex text field. Picker `input` events only update
 * a local preview; the native `change` event (picker closed) or blur commits.
 */
export function ColorField(props: ColorFieldProps) {
  const { label, value, onCommit } = props;
  const id = useId();
  const errorId = `${id}-error`;
  const pickerRef = useRef<HTMLInputElement>(null);
  const [pickerDraft, setPickerDraft] = useState<string | null>(null);
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const committed = value.toUpperCase();
  const preview = pickerDraft ?? committed;

  const commitColor = (raw: string): boolean => {
    const hex = normalizeHexInput(raw);
    if (!hex) {
      setError(`${label} must be a six-digit hex color like #A1B2C3.`);
      return false;
    }
    if (hex !== committed) {
      const result = onCommit(hex);
      if (!result.ok) {
        setError(result.error);
        return false;
      }
    }
    setError(null);
    return true;
  };

  const onNativeChange = useEffectEvent((event: Event) => {
    const target = event.target as HTMLInputElement;
    commitColor(target.value);
    setPickerDraft(null);
  });

  useEffect(() => {
    const input = pickerRef.current;
    if (!input) return;
    const listener = (event: Event) => onNativeChange(event);
    input.addEventListener('change', listener);
    return () => input.removeEventListener('change', listener);
  }, []);

  const commitHex = () => {
    if (hexDraft === null) return;
    if (commitColor(hexDraft)) setHexDraft(null);
  };

  return (
    <div className="ctl-field">
      <label className="ctl-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="ctl-color">
        <input
          ref={pickerRef}
          className="ctl-color__picker"
          type="color"
          aria-label={`${label} picker`}
          value={preview.toLowerCase()}
          onChange={(event) => setPickerDraft(event.target.value.toUpperCase())}
          onBlur={() => {
            if (pickerDraft !== null) {
              commitColor(pickerDraft);
              setPickerDraft(null);
            }
          }}
        />
        <input
          id={id}
          className="ctl-input ctl-input--hex"
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={7}
          value={hexDraft ?? preview}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setHexDraft(event.target.value);
            setError(null);
          }}
          onBlur={commitHex}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitHex();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setHexDraft(null);
              setError(null);
            }
          }}
        />
      </div>
      <FieldError id={errorId} message={error} />
    </div>
  );
}

export interface TextFieldProps {
  label: string;
  value: string;
  maxLength: number;
  className?: string;
  hideLabel?: boolean;
  onCommit: Commit<string>;
}

/** Single-line text field that commits on blur or Enter. */
export function TextField(props: TextFieldProps) {
  const { label, value, maxLength, onCommit } = props;
  const id = useId();
  const errorId = `${id}-error`;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    if (draft.trim() !== value) {
      const result = onCommit(draft);
      if (!result.ok) {
        setError(result.error);
        return;
      }
    }
    setDraft(null);
    setError(null);
  };

  return (
    <div className={`ctl-field ${props.className ?? ''}`}>
      <label className={props.hideLabel ? 'visually-hidden' : 'ctl-field__label'} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="ctl-input"
        type="text"
        autoComplete="off"
        maxLength={maxLength + 20}
        value={draft ?? value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setDraft(null);
            setError(null);
          }
        }}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}
