/**
 * Direct resize handles (P1) for the selected card: four corners and four
 * edges inside a frame that copies the card's geometry and rotation, so the
 * handles follow the rotated card. The frame lives in the foreground world
 * layer, above the yarn and below the fasteners. Handle sizes are screen
 * pixels: CSS scales them by --pb-inv-zoom.
 */
import { memo } from 'react';
import type { CSSProperties } from 'react';
import { useBoardStore } from '@/core';
import type { Note } from '@/core';
import { RESIZE_HANDLES, RESIZE_HANDLE_LABELS, handleCursor } from './resize-geometry';
import { useResizeGesture } from './useResizeGesture';

export const ResizeHandles = memo(function ResizeHandles(props: { note: Note }) {
  const { note } = props;
  const zoom = useBoardStore((s) => s.ui.camera.zoom);
  const gesture = useResizeGesture(note.id);
  const style = {
    left: note.x,
    top: note.y,
    width: note.width,
    height: note.height,
    transform: note.rotationDeg ? `rotate(${note.rotationDeg}deg)` : undefined,
    transformOrigin: `${note.anchor.u * 100}% ${note.anchor.v * 100}%`,
    '--pb-inv-zoom': String(1 / zoom),
  } as CSSProperties;

  return (
    <div className="pb-resize-frame" style={style} data-testid={`resize-frame-${note.id}`} data-resize-for={note.id}>
      {RESIZE_HANDLES.map((handle) => (
        <div
          key={handle}
          className={`pb-resize-handle pb-resize-handle--${handle}`}
          style={{ cursor: handleCursor(handle, note.rotationDeg) }}
          role="button"
          tabIndex={-1}
          aria-label={RESIZE_HANDLE_LABELS[handle]}
          data-board-interactive=""
          data-resize-handle={handle}
          data-testid={`resize-${handle}-${note.id}`}
          onPointerDown={(event) => gesture.onPointerDown(event, handle)}
          onPointerMove={gesture.onPointerMove}
          onPointerUp={gesture.onPointerUp}
          onPointerCancel={gesture.onPointerCancel}
          onLostPointerCapture={gesture.onLostPointerCapture}
        />
      ))}
    </div>
  );
});
