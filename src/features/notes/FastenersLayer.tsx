/**
 * Pushpins and magnets in the foreground world layer (contract §1, §6).
 * Each fastener sits exactly at getPinWorld(effectiveNote), so paper, pin and
 * yarn follow the same drag preview. Automatic kinds resolve from the board
 * material; manual overrides stay as chosen.
 */
import { memo } from 'react';
import type { CSSProperties } from 'react';
import {
  DEFAULT_FASTENER_COLOR,
  getEffectiveNote,
  getPinWorld,
  isHexColor,
  resolveFastener,
  useBoardStore,
} from '@/core';
import type { NoteId } from '@/core';
import { ResizeHandles } from './ResizeHandles';
import { useNoteGesture } from './useNoteGesture';
import './notes.css';

export function FastenersLayer() {
  const notes = useBoardStore((s) => s.document.notes);
  const preview = useBoardStore((s) => s.ui.dragPreview);
  const material = useBoardStore((s) => s.document.appearance.material);
  const selection = useBoardStore((s) => s.ui.selection);
  const connectFromId = useBoardStore((s) => s.ui.connectFromId);
  const tool = useBoardStore((s) => s.ui.tool);
  const editingNoteId = useBoardStore((s) => s.ui.editingNoteId);
  const selectedId = selection?.kind === 'note' ? selection.id : null;
  // Resize handles: selected card, select mode, not while its text is edited.
  const resizable =
    tool === 'select' && selectedId !== null && selectedId !== editingNoteId
      ? notes.find((n) => n.id === selectedId)
      : undefined;

  return (
    <div className="pb-fasteners-layer" data-testid="fasteners-layer" data-tool={tool}>
      {resizable && <ResizeHandles key={resizable.id} note={getEffectiveNote(resizable, preview)} />}
      {notes.map((note) => {
        const pin = getPinWorld(getEffectiveNote(note, preview));
        return (
          <FastenerView
            key={note.id}
            noteId={note.id}
            x={pin.x}
            y={pin.y}
            kind={resolveFastener(note.fastener.kind, material)}
            color={isHexColor(note.fastener.color) ? note.fastener.color : DEFAULT_FASTENER_COLOR}
            selected={note.id === selectedId}
            connectSource={note.id === connectFromId}
            dragging={preview?.noteId === note.id}
          />
        );
      })}
    </div>
  );
}

interface FastenerViewProps {
  noteId: NoteId;
  x: number;
  y: number;
  kind: 'pin' | 'magnet';
  color: string;
  selected: boolean;
  connectSource: boolean;
  dragging: boolean;
}

const FastenerView = memo(function FastenerView(props: FastenerViewProps) {
  const { noteId, x, y, kind, color, selected, connectSource, dragging } = props;
  const gesture = useNoteGesture(noteId);
  const style = { left: x, top: y, '--pb-fastener': color } as CSSProperties;
  const className = [
    'pb-fastener',
    `pb-fastener--${kind}`,
    selected && 'is-selected',
    connectSource && 'is-connect-source',
    dragging && 'is-dragging',
  ]
    .filter(Boolean)
    .join(' ');

  // The card is the keyboard and screen reader equivalent of its fastener,
  // so the fastener is a pointer-only target hidden from assistive tech.
  return (
    <div
      className={className}
      style={style}
      aria-hidden="true"
      data-board-interactive=""
      data-fastener-for={noteId}
      data-fastener-kind={kind}
      data-testid={`fastener-${noteId}`}
      onPointerDown={gesture.onPointerDown}
      onPointerMove={gesture.onPointerMove}
      onPointerUp={gesture.onPointerUp}
      onPointerCancel={gesture.onPointerCancel}
      onLostPointerCapture={gesture.onLostPointerCapture}
    >
      <span className="pb-fastener__shadow" />
      <span className="pb-fastener__body" />
    </div>
  );
});
