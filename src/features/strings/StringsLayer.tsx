/**
 * Yarn layer (contract §1, §7–§9). One viewport-sized SVG in screen space. The
 * root is pointer-transparent; the camera transform is applied to one group.
 * Only hit strokes in select mode take pointer input.
 */
import { useCallback, useMemo } from 'react';
import { getEffectiveNote, useBoardActions, useBoardStore } from '@/core';
import type { BoardState, ConnectionId, Note, NoteId } from '@/core';
import { ConnectDraft } from './ConnectDraft';
import { ConnectionString } from './ConnectionString';
import './strings.css';

const selectSelectedConnectionId = (s: BoardState): ConnectionId | null =>
  s.ui.selection?.kind === 'connection' ? s.ui.selection.id : null;

export function StringsLayer() {
  const camera = useBoardStore((s) => s.ui.camera);
  const notes = useBoardStore((s) => s.document.notes);
  const connections = useBoardStore((s) => s.document.connections);
  const preview = useBoardStore((s) => s.ui.dragPreview);
  const tool = useBoardStore((s) => s.ui.tool);
  const selectedId = useBoardStore(selectSelectedConnectionId);
  const actions = useBoardActions();

  const noteMap = useMemo(() => {
    const map = new Map<NoteId, Note>();
    for (const note of notes) map.set(note.id, note);
    return map;
  }, [notes]);

  const onSelect = useCallback(
    (id: ConnectionId) => actions.select({ kind: 'connection', id }),
    [actions],
  );

  const interactive = tool === 'select';
  const resolve = (id: NoteId): Note | undefined => {
    const note = noteMap.get(id);
    // getEffectiveNote returns the same reference for unaffected notes, so
    // memoized strings that do not touch the dragged note skip re-rendering.
    return note ? getEffectiveNote(note, preview) : undefined;
  };

  return (
    <svg
      className="pb-strings"
      data-testid="strings-layer"
      width="100%"
      height="100%"
      style={{ pointerEvents: 'none' }}
    >
      <g
        data-testid="strings-world"
        transform={`translate(${camera.x} ${camera.y}) scale(${camera.zoom})`}
      >
        {connections.map((connection) => (
          <ConnectionString
            key={connection.id}
            connection={connection}
            from={resolve(connection.from)}
            to={resolve(connection.to)}
            zoom={camera.zoom}
            selected={connection.id === selectedId}
            interactive={interactive}
            onSelect={onSelect}
          />
        ))}
        <ConnectDraft />
      </g>
    </svg>
  );
}
