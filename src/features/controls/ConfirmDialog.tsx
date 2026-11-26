import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useIsolatedEvents } from './useIsolatedEvents';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm(): void;
  onCancel(): void;
}

/**
 * Modal confirmation. Focus starts on Cancel (the safe choice). Escape
 * cancels. Tab cycles between the two buttons. Global shortcuts are inactive
 * while it is open because it is an `alertdialog` with `aria-modal`.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<Element | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useIsolatedEvents(backdropRef);

  useEffect(() => {
    returnFocus.current = document.activeElement;
    cancelRef.current?.focus();
    return () => {
      const el = returnFocus.current;
      if (el instanceof HTMLElement && el.isConnected) el.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onCancel();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
      next?.focus();
    }
  };

  return (
    <div ref={backdropRef} className="ctl-dialog-backdrop" data-board-ui>
      <div
        className="ctl-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ctl-dialog-title"
        aria-describedby="ctl-dialog-message"
        onKeyDown={onKeyDown}
      >
        <h2 id="ctl-dialog-title" className="ctl-dialog__title">
          {props.title}
        </h2>
        <p id="ctl-dialog-message" className="ctl-dialog__message">
          {props.message}
        </p>
        <div className="ctl-dialog__actions">
          <button ref={cancelRef} type="button" className="ctl-button" onClick={props.onCancel}>
            Cancel
          </button>
          <button ref={confirmRef} type="button" className="ctl-button ctl-button--danger" onClick={props.onConfirm}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
