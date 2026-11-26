/**
 * Pointer gesture for the direct resize handles of the selected card.
 *
 * Primary pointer in select mode only. After DRAG_THRESHOLD_PX screen pixels
 * the gesture publishes a resize preview through the shared drag preview
 * (x, y, width, height), so paper, fastener and yarn follow the same values.
 * Release commits once through commitDrag (one history entry; none for a
 * no-op). The gesture is canceled without a commit on pointercancel, lost
 * pointer capture, Escape, window blur, a tool change, the start of text
 * editing, a selection change, a preview cleared by shared state (for example
 * cancelInteraction or undo) or deletion of the card. Pan buttons and the hand
 * tool stay with the viewport.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { notify, useBoardStore, useViewportApi } from '@/core';
import type { NoteId, Vec2 } from '@/core';
import { resizeFromHandle } from './resize-geometry';
import type { ResizeFrame, ResizeHandle } from './resize-geometry';
import { DRAG_THRESHOLD_PX } from './useNoteGesture';

interface ActiveResize {
  pointerId: number;
  element: Element;
  handle: ResizeHandle;
  startClient: Vec2;
  startWorld: Vec2;
  start: ResizeFrame;
  active: boolean;
  dispose: () => void;
}

export interface ResizeGestureHandlers {
  onPointerDown(event: ReactPointerEvent<Element>, handle: ResizeHandle): void;
  onPointerMove(event: ReactPointerEvent<Element>): void;
  onPointerUp(event: ReactPointerEvent<Element>): void;
  onPointerCancel(event: ReactPointerEvent<Element>): void;
  onLostPointerCapture(event: ReactPointerEvent<Element>): void;
}

export function useResizeGesture(noteId: NoteId): ResizeGestureHandlers {
  const api = useViewportApi();
  const gestureRef = useRef<ActiveResize | null>(null);

  const finish = useCallback(
    (commit: boolean) => {
      const gesture = gestureRef.current;
      if (!gesture) return;
      gestureRef.current = null;
      gesture.dispose();
      if (gesture.element.hasPointerCapture(gesture.pointerId)) {
        gesture.element.releasePointerCapture(gesture.pointerId);
      }
      if (!gesture.active) return;
      const { ui, actions } = useBoardStore.getState();
      if (ui.dragPreview?.noteId !== noteId) return;
      if (commit) {
        const result = actions.commitDrag();
        if (!result.ok) notify(result.error, 'error');
      } else {
        actions.setDragPreview(null);
      }
    },
    [noteId],
  );

  useEffect(() => () => finish(false), [finish]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<Element>, handle: ResizeHandle) => {
      if (event.button !== 0 || !event.isPrimary) return;
      if (gestureRef.current) return;
      const { ui, document } = useBoardStore.getState();
      if (ui.tool !== 'select' || ui.editingNoteId === noteId) return;
      const note = document.notes.find((n) => n.id === noteId);
      if (!note) return;
      // The handle owns this press: the card below must not start a move.
      event.stopPropagation();
      event.preventDefault();

      const element = event.currentTarget;
      const startClient = { x: event.clientX, y: event.clientY };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') finish(false);
      };
      const onBlur = () => finish(false);
      const unsubscribe = useBoardStore.subscribe((state) => {
        const g = gestureRef.current;
        if (!g) return;
        const sel = state.ui.selection;
        if (
          state.ui.tool !== 'select' ||
          state.ui.editingNoteId === noteId ||
          !(sel?.kind === 'note' && sel.id === noteId) ||
          !state.document.notes.some((n) => n.id === noteId) ||
          (g.active && state.ui.dragPreview?.noteId !== noteId)
        ) {
          finish(false);
        }
      });
      window.addEventListener('keydown', onKeyDown, true);
      window.addEventListener('blur', onBlur);

      gestureRef.current = {
        pointerId: event.pointerId,
        element,
        handle,
        startClient,
        startWorld: api.clientToWorld(startClient),
        start: {
          x: note.x,
          y: note.y,
          width: note.width,
          height: note.height,
          rotationDeg: note.rotationDeg,
          anchor: note.anchor,
        },
        active: false,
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
      event.stopPropagation();
      if (!gesture.active) {
        const dx = event.clientX - gesture.startClient.x;
        const dy = event.clientY - gesture.startClient.y;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        gesture.active = true;
      }
      // Fresh camera and rect on every move (contract §7).
      const world = api.clientToWorld({ x: event.clientX, y: event.clientY });
      const next = resizeFromHandle(gesture.start, gesture.handle, {
        x: world.x - gesture.startWorld.x,
        y: world.y - gesture.startWorld.y,
      });
      useBoardStore.getState().actions.setDragPreview({ noteId, ...next });
    },
    [api, noteId],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      event.stopPropagation();
      finish(true);
    },
    [finish],
  );

  const onCancel = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const gesture = gestureRef.current;
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      event.stopPropagation();
      finish(false);
    },
    [finish],
  );

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onCancel, onLostPointerCapture: onCancel };
}
