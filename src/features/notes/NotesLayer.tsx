/**
 * Paper and photo cards in world coordinates (contract §6–§8). Rendered inside
 * the viewport's world-transformed wrapper, in document order (back to front).
 */
import { memo, useCallback, useRef } from 'react';
import type { CSSProperties, FocusEvent, KeyboardEvent, MouseEvent } from 'react';
import {
  DEFAULT_PAPER_COLOR,
  DEFAULT_TEXT_COLOR,
  LIMITS,
  getEffectiveNote,
  isHexColor,
  notify,
  useBoardStore,
} from '@/core';
import type { Note, Tool } from '@/core';
import { NoteEditor } from './NoteEditor';
import { isSafeImageUrl, noteLabel } from './labels';
import { isEditorTarget, useNoteGesture } from './useNoteGesture';
import './notes.css';

export function NotesLayer() {
  const notes = useBoardStore((s) => s.document.notes);
  const preview = useBoardStore((s) => s.ui.dragPreview);
  const selection = useBoardStore((s) => s.ui.selection);
  const connectFromId = useBoardStore((s) => s.ui.connectFromId);
  const editingNoteId = useBoardStore((s) => s.ui.editingNoteId);
  const tool = useBoardStore((s) => s.ui.tool);
  const zoom = useBoardStore((s) => s.ui.camera.zoom);
  const selectedId = selection?.kind === 'note' ? selection.id : null;
  const style = { '--pb-inv-zoom': String(1 / zoom) } as CSSProperties;

  return (
    <div className="pb-notes-layer" data-testid="notes-layer" data-tool={tool} style={style}>
      {notes.map((note) => (
        <NoteCard
          key={note.id}
          note={getEffectiveNote(note, preview)}
          selected={note.id === selectedId}
          connectSource={note.id === connectFromId}
          editing={note.id === editingNoteId}
          dragging={preview?.noteId === note.id}
          tool={tool}
        />
      ))}
    </div>
  );
}

interface NoteCardProps {
  note: Note;
  selected: boolean;
  connectSource: boolean;
  editing: boolean;
  dragging: boolean;
  tool: Tool;
}

const NoteCard = memo(function NoteCard(props: NoteCardProps) {
  const { note, selected, connectSource, editing, dragging, tool } = props;
  const cardRef = useRef<HTMLDivElement>(null);
  const gesture = useNoteGesture(note.id);
  const focusCard = useCallback(() => cardRef.current?.focus(), []);

  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isEditorTarget(event.target)) return;
    if (useBoardStore.getState().ui.tool !== 'select') return;
    useBoardStore.getState().actions.setEditingNote(note.id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || isEditorTarget(event.target)) return;
    if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const { ui, actions } = useBoardStore.getState();
    if (ui.tool === 'select') {
      event.preventDefault();
      actions.select({ kind: 'note', id: note.id });
      actions.setEditingNote(note.id);
    } else if (ui.tool === 'connect') {
      event.preventDefault();
      const result = actions.chooseConnectEndpoint(note.id);
      if (!result.ok) notify(result.error, 'error');
    }
  };

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const { ui, actions } = useBoardStore.getState();
    if (ui.tool !== 'select') return;
    const sel = ui.selection;
    if (!(sel?.kind === 'note' && sel.id === note.id)) actions.select({ kind: 'note', id: note.id });
  };

  const paper = isHexColor(note.paperColor) ? note.paperColor : DEFAULT_PAPER_COLOR;
  const ink = isHexColor(note.textColor) ? note.textColor : DEFAULT_TEXT_COLOR;
  const style = {
    left: note.x,
    top: note.y,
    width: note.width,
    height: note.height,
    transform: note.rotationDeg ? `rotate(${note.rotationDeg}deg)` : undefined,
    transformOrigin: `${note.anchor.u * 100}% ${note.anchor.v * 100}%`,
    '--pb-paper': paper,
    '--pb-ink': ink,
  } as CSSProperties;

  const className = [
    'pb-note',
    `pb-note--${note.paperStyle}`,
    `pb-note--${note.kind}`,
    selected && 'is-selected',
    connectSource && 'is-connect-source',
    editing && 'is-editing',
    dragging && 'is-dragging',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={cardRef}
      className={className}
      style={style}
      role="group"
      aria-roledescription={note.kind === 'image' ? 'photo card' : 'note'}
      aria-label={noteLabel(note)}
      aria-current={selected ? 'true' : undefined}
      aria-keyshortcuts={tool === 'select' ? 'Enter' : undefined}
      tabIndex={0}
      data-board-interactive=""
      data-note-id={note.id}
      data-testid={`note-${note.id}`}
      onPointerDown={gesture.onPointerDown}
      onPointerMove={gesture.onPointerMove}
      onPointerUp={gesture.onPointerUp}
      onPointerCancel={gesture.onPointerCancel}
      onLostPointerCapture={gesture.onLostPointerCapture}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      {note.kind === 'text' ? (
        editing ? (
          <NoteEditor
            noteId={note.id}
            field="text"
            initialValue={note.text}
            maxLength={LIMITS.maxTextLength}
            label="Note text"
            className="pb-note__editor pb-note__text"
            onRequestFocusCard={focusCard}
          />
        ) : (
          <div className="pb-note__text">{note.text}</div>
        )
      ) : (
        <>
          <div className="pb-note__frame">
            {isSafeImageUrl(note.image.dataUrl) ? (
              <img className="pb-note__image" src={note.image.dataUrl} alt={note.image.alt} draggable={false} />
            ) : (
              <span className="pb-note__missing">Image unavailable</span>
            )}
          </div>
          {editing ? (
            <NoteEditor
              noteId={note.id}
              field="caption"
              initialValue={note.caption}
              maxLength={LIMITS.maxCaptionLength}
              label="Photo caption"
              className="pb-note__editor pb-note__caption"
              onRequestFocusCard={focusCard}
            />
          ) : (
            <div className="pb-note__caption">{note.caption}</div>
          )}
        </>
      )}
    </div>
  );
});
