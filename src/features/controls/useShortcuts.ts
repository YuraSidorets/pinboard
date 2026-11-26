/**
 * Global keyboard shortcuts (contract §8). Listens on window. Ignores events
 * from editable targets and while a modal dialog is open. Space is not handled
 * here: it belongs to the viewport.
 */
import { useEffect, useEffectEvent } from 'react';
import { notify, useBoardStore } from '@/core';

const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [data-board-editor]';
const DIALOG_SELECTOR = 'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]';

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return target.closest(EDITABLE_SELECTOR) !== null;
}

export function hasActiveDialog(target: EventTarget | null): boolean {
  if (target instanceof Element && target.closest(DIALOG_SELECTOR)) return true;
  return document.querySelector(DIALOG_SELECTOR) !== null;
}

export interface ShortcutHandlers {
  addText(): void;
  fit(): void;
  resetZoom(): void;
  zoom(direction: 1 | -1): void;
  /** Close the board menu if open. Returns true if Escape was consumed. */
  closeMenu(): boolean;
  /** Close the board settings panel if open. Returns true if Escape was consumed. */
  closePanel(): boolean;
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (isEditableTarget(event.target) || hasActiveDialog(event.target)) return;
    const state = useBoardStore.getState();
    if (state.ui.editingNoteId !== null) return;
    const { actions } = state;
    const key = event.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;
    const mod = event.ctrlKey || event.metaKey;

    if (mod) {
      if (event.altKey) return;
      if (lower === 'z' && !event.shiftKey) {
        event.preventDefault();
        actions.undo();
      } else if ((lower === 'z' && event.shiftKey) || (lower === 'y' && !event.shiftKey)) {
        event.preventDefault();
        actions.redo();
      } else if (key === '0' && !event.shiftKey) {
        event.preventDefault();
        handlers.resetZoom();
      }
      return;
    }
    if (event.altKey) return;

    // Shift+1 fits content. `key` is "!" on US layouts, so check the code too.
    if (event.shiftKey && event.code === 'Digit1') {
      event.preventDefault();
      handlers.fit();
      return;
    }

    switch (lower) {
      case 'v':
        actions.setTool('select');
        break;
      case 'h':
        actions.setTool('pan');
        break;
      case 'c':
        actions.setTool('connect');
        break;
      case 'n':
      case 't':
        if (event.repeat) return;
        handlers.addText();
        break;
      case 'f':
        handlers.fit();
        break;
      case '0':
        handlers.resetZoom();
        break;
      case '+':
      case '=':
        handlers.zoom(1);
        break;
      case '-':
      case '_':
        handlers.zoom(-1);
        break;
      case 'Delete':
      case 'Backspace': {
        if (!state.ui.selection) return;
        const result = actions.removeSelected();
        if (!result.ok) notify(result.error, 'error');
        break;
      }
      case 'Escape': {
        // Innermost first: open menu, unfinished gesture, selection, settings panel.
        if (handlers.closeMenu()) break;
        const { ui } = state;
        if (ui.connectFromId !== null || ui.dragPreview !== null) {
          actions.cancelInteraction();
        } else if (ui.selection !== null) {
          actions.select(null);
        } else if (!handlers.closePanel()) {
          return;
        }
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
