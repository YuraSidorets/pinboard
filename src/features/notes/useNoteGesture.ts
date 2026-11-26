/**
 * Pointer gesture shared by a note card and its fastener (contract §8).
 *
 * Select tool: select on primary pointer down, start a drag after
 * DRAG_THRESHOLD_PX screen pixels, publish one shared drag preview while
 * moving and commit it once on release. Connect tool: a click (no drag)
 * chooses the connection endpoint. Pan tool and non-primary buttons are left
 * to the viewport.
 *
 * A gesture is canceled without a commit on pointercancel, lost pointer
 * capture, Escape, window blur, a tool change, a preview cleared by shared
 * state (for example cancelInteraction) or deletion of the note.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { notify, useBoardStore, useViewportApi } from '@/core';
import type { NoteId, Tool, Vec2 } from '@/core';

/** Movement in CSS (screen) pixels before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 4;

interface ActiveGesture {
  pointerId: number;
  element: Element;
  tool: Tool;
  startClient: Vec2;
  startWorld: Vec2;
  origin: Vec2;
  moved: boolean;
  dragging: boolean;
  dispose: () => void;
}

/** True when the event started inside a text editor of the board. */
export function isEditorTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-board-editor]') !== null;
}

export interface NoteGestureHandlers {
  onPointerDown(event: ReactPointerEvent<Element>): void;
  onPointerMove(event: ReactPointerEvent<Element>): void;
  onPointerUp(event: ReactPointerEvent<Element>): void;
  onPointerCancel(event: ReactPointerEvent<Element>): void;
  onLostPointerCapture(event: ReactPointerEvent<Element>): void;
}

export function useNoteGesture(noteId: NoteId): NoteGestureHandlers {
  const api = useViewportApi();
  const gestureRef = useRef<ActiveGesture | null>(null);

  const finish = useCallback(
    (commit: boolean): ActiveGesture | null => {
      const gesture = gestureRef.current;
      if (!gesture) return null;
      gestureRef.current = null;
      gesture.dispose();
      if (gesture.element.hasPointerCapture(gesture.pointerId)) {
        gesture.element.releasePointerCapture(gesture.pointerId);
      }
      if (gesture.dragging) {
        const { ui, actions } = useBoardStore.getState();
        if (ui.dragPreview?.noteId === noteId) {
          if (commit) {
            const result = actions.commitDrag();
            if (!result.ok) notify(result.error, 'error');
          } else {
            actions.setDragPreview(null);
          }
        }
      }
      return gesture;
    },
    [noteId],
  );

  // Cancel a gesture still running when the component unmounts.
  useEffect(() => () => void finish(false), [finish]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<Element>) => {
      if (event.button !== 0 || !event.isPrimary) return;
      if (isEditorTarget(event.target)) return;
      if (gestureRef.current) return;
      const { ui, document, actions } = useBoardStore.getState();
      if (ui.tool === 'pan') return;
      const note = document.notes.find((n) => n.id === noteId);
      if (!note) return;

      if (ui.tool === 'select') {
        const sel = ui.selection;
        if (!(sel?.kind === 'note' && sel.id === noteId)) actions.select({ kind: 'note', id: noteId });
      }

      const element = event.currentTarget;
      const startClient = { x: event.clientX, y: event.clientY };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') finish(false);
      };
      const onBlur = () => finish(false);
      const unsubscribe = useBoardStore.subscribe((state) => {
        const g = gestureRef.current;
        if (!g) return;
        if (state.ui.tool !== g.tool || !state.document.notes.some((n) => n.id === noteId)) {
          finish(false);
          return;
        }
        if (g.dragging && state.ui.dragPreview?.noteId !== noteId) finish(false);
      });
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('blur', onBlur);

      gestureRef.current = {
        pointerId: event.pointerId,
        element,
        tool: ui.tool,
        startClient,
        startWorld: api.clientToWorld(startClient),
        origin: { x: note.x, y: note.y },
        moved: false,
        dragging: false,
        dispose: () => {
          unsubscribe();
          window.removeEventListener('keydown', onKeyDown, true);
          window.removeEventListener('blur', onBlur);
        },
      };
      element.setPointerCapture(event.pointerId);
    },
    [api, finish, noteId],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (!gesture.moved) {
        const dx = event.clientX - gesture.startClient.x;
        const dy = event.clientY - gesture.startClient.y;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        gesture.moved = true;
      }
      if (gesture.tool !== 'select') return;
      gesture.dragging = true;
      // Fresh camera and rect on every move: correct at any zoom, and the
      // grabbed world point stays under the cursor if the camera changes.
      const world = api.clientToWorld({ x: event.clientX, y: event.clientY });
      useBoardStore.getState().actions.setDragPreview({
        noteId,
        x: gesture.origin.x + (world.x - gesture.startWorld.x),
        y: gesture.origin.y + (world.y - gesture.startWorld.y),
      });
    },
    [api, noteId],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      finish(true);
      if (gesture.tool === 'connect' && !gesture.moved) {
        const { ui, actions } = useBoardStore.getState();
        if (ui.tool !== 'connect') return;
        const result = actions.chooseConnectEndpoint(noteId);
        if (!result.ok) notify(result.error, 'error');
      }
    },
    [finish, noteId],
  );

  const onCancel = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      finish(false);
    },
    [finish],
  );

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onCancel, onLostPointerCapture: onCancel };
}
