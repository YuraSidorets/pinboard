/**
 * In-place plain-text editor for a note's text or a photo caption (§8).
 * Local buffer; blur or Ctrl/Cmd+Enter commits through updateNote, Escape
 * cancels. A close happens at most once, so blur after Escape never commits.
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import { notify, useBoardStore } from '@/core';
import type { NoteId } from '@/core';

export interface NoteEditorProps {
  noteId: NoteId;
  field: 'text' | 'caption';
  initialValue: string;
  maxLength: number;
  label: string;
  className?: string;
  /** Called after Escape or Ctrl/Cmd+Enter so focus returns to the card. */
  onRequestFocusCard(): void;
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

export function NoteEditor(props: NoteEditorProps) {
  const { noteId, field, initialValue, maxLength, onRequestFocusCard } = props;
  const [value, setValue] = useState(initialValue);
  const closedRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, []);

  const close = (commit: boolean) => {
    if (closedRef.current) return;
    closedRef.current = true;
    const { actions } = useBoardStore.getState();
    if (commit && value !== initialValue) {
      const patch = field === 'text' ? { text: value } : { caption: value };
      const result = actions.updateNote(noteId, patch);
      if (!result.ok) notify(result.error, 'error');
    }
    if (useBoardStore.getState().ui.editingNoteId === noteId) actions.setEditingNote(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Keep editing keys away from card and board handlers.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      close(false);
      onRequestFocusCard();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      close(true);
      onRequestFocusCard();
    }
  };

  return (
    <textarea
      ref={textareaRef}
      className={props.className}
      data-board-editor=""
      aria-label={props.label}
      value={value}
      maxLength={maxLength}
      spellCheck
      onChange={(e) => setValue(e.target.value.slice(0, maxLength))}
      onBlur={() => close(true)}
      onKeyDown={onKeyDown}
      onKeyUp={stop}
      onPointerDown={stop}
      onDoubleClick={stop}
      onClick={stop}
    />
  );
}
