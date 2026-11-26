/**
 * Board viewport: coordinate context, layer composition and gesture routing.
 * Normative source: docs/02-architecture-contract.md §6–§8.
 *
 * Layer order: background, notes (world transform), connections (screen SVG),
 * fasteners (world transform), chrome. Wrappers are pointer-transparent.
 *
 * Routing (all native listeners on the viewport root):
 * - wheel: cursor-centered zoom, except over UI or an editor.
 * - capture pointerdown: middle button, Space + primary and hand-tool primary
 *   claim a pan even over notes or strings (propagation stops, so the card
 *   never sees the press). Never over UI or an editor.
 * - capture pointerdown: plain primary on empty surface pans after
 *   PAN_THRESHOLD_PX; without movement it clears selection and pending link.
 * - capture pointermove: in connect mode, updates `pointerWorld`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { clientToWorld, createViewportApi, useBoardStore, ViewportApiProvider, zoomAtClient } from '@/core';
import type { Rect, ViewportProps } from '@/core';
import {
  isDialogActive,
  isInteractiveTarget,
  isSpaceKey,
  isTextEntryTarget,
  isUiOrEditorTarget,
  normalizeWheelDelta,
  PAN_THRESHOLD_PX,
  wheelZoomFactor,
} from './gestures';
import './viewport.css';

type GesturePhase = 'idle' | 'pressing' | 'panning';
type Cursor = 'default' | 'grab' | 'grabbing' | 'crosshair';

interface ActiveGesture {
  pointerId: number;
  /** `pan`: priority pan (middle, Space, hand tool). `blank`: primary press on empty surface. */
  kind: 'pan' | 'blank';
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  moved: boolean;
}

const EMPTY_RECT: Rect = { left: 0, top: 0, width: 0, height: 0 };

function readRect(el: HTMLElement | null): Rect {
  if (!el) return EMPTY_RECT;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function Viewport(props: ViewportProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const camera = useBoardStore((s) => s.ui.camera);
  const tool = useBoardStore((s) => s.ui.tool);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [phase, setPhase] = useState<GesturePhase>('idle');

  const api = useMemo(
    () =>
      createViewportApi(
        () => readRect(rootRef.current),
        () => useBoardStore.getState().ui.camera,
      ),
    [],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const win = root.ownerDocument.defaultView ?? window;
    const doc = root.ownerDocument;

    let active: ActiveGesture | null = null;
    let space = false;
    let suppressClick = false;

    const setSpace = (held: boolean) => {
      if (space === held) return;
      space = held;
      setSpaceHeld(held);
    };

    const updatePointerWorld = (clientX: number, clientY: number) => {
      const { ui, actions } = useBoardStore.getState();
      if (ui.tool !== 'connect') return;
      actions.setPointerWorld(clientToWorld({ x: clientX, y: clientY }, readRect(root), ui.camera));
    };

    const panBy = (dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return;
      const { ui, actions } = useBoardStore.getState();
      actions.setCamera({ x: ui.camera.x + dx, y: ui.camera.y + dy, zoom: ui.camera.zoom });
    };

    const startGesture = (event: PointerEvent, kind: ActiveGesture['kind']) => {
      active = {
        pointerId: event.pointerId,
        kind,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
      };
      try {
        root.setPointerCapture(event.pointerId);
      } catch (error) {
        // The pointer is no longer active (for example a synthetic event).
        // The gesture still works while the pointer stays over the viewport.
        console.warn('Viewport: pointer capture unavailable', error);
      }
      setPhase(kind === 'pan' ? 'panning' : 'pressing');
    };

    /** End the current gesture without any click action. Returns the ended gesture. */
    const endGesture = (): ActiveGesture | null => {
      const ended = active;
      if (!ended) return null;
      active = null;
      if (root.hasPointerCapture(ended.pointerId)) root.releasePointerCapture(ended.pointerId);
      setPhase('idle');
      return ended;
    };

    const clearOnBlankClick = () => {
      const { ui, actions } = useBoardStore.getState();
      if (ui.connectFromId !== null) actions.cancelInteraction();
      if (useBoardStore.getState().ui.selection !== null) actions.select(null);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (active) return; // One gesture at a time; extra touches are ignored.
      suppressClick = false;
      if (isUiOrEditorTarget(event.target)) return;
      const { tool: currentTool } = useBoardStore.getState().ui;
      const priorityPan =
        event.button === 1 || (event.button === 0 && (space || currentTool === 'pan'));
      if (priorityPan) {
        // Claim the press before notes or strings see it; also stops middle-click autoscroll.
        event.preventDefault();
        event.stopPropagation();
        startGesture(event, 'pan');
        return;
      }
      if (event.button !== 0) return;
      if (isInteractiveTarget(event.target)) return; // Notes or strings own this press.
      // Not prevented: an open editor must still blur and commit.
      startGesture(event, 'blank');
    };

    const onPointerMove = (event: PointerEvent) => {
      if (active && event.pointerId === active.pointerId) {
        const g = active;
        if (g.kind === 'blank' && !g.moved) {
          const distance = Math.hypot(event.clientX - g.startX, event.clientY - g.startY);
          if (distance < PAN_THRESHOLD_PX) return;
          g.moved = true;
          setPhase('panning');
        }
        const dx = event.clientX - g.lastX;
        const dy = event.clientY - g.lastY;
        g.lastX = event.clientX;
        g.lastY = event.clientY;
        if (dx !== 0 || dy !== 0) g.moved = true;
        panBy(dx, dy);
        updatePointerWorld(event.clientX, event.clientY);
        return;
      }
      if (isUiOrEditorTarget(event.target)) return;
      updatePointerWorld(event.clientX, event.clientY);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.pointerId) return;
      const ended = endGesture();
      if (!ended) return;
      if (ended.kind === 'blank' && !ended.moved) {
        clearOnBlankClick();
      } else {
        // The click after a pan must not select whatever is under the pointer.
        suppressClick = true;
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (active && event.pointerId === active.pointerId) endGesture();
    };

    const onPointerLeave = () => {
      if (active) return;
      const { ui, actions } = useBoardStore.getState();
      if (ui.tool === 'connect') actions.setPointerWorld(null);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    };

    const onWheel = (event: WheelEvent) => {
      if (isUiOrEditorTarget(event.target)) return;
      event.preventDefault(); // Only over the board itself.
      const rect = readRect(root);
      const delta = normalizeWheelDelta(event.deltaY, event.deltaMode, rect.height);
      if (delta === 0) return;
      const { ui, actions } = useBoardStore.getState();
      const point = { x: event.clientX, y: event.clientY };
      const next = zoomAtClient(ui.camera, point, rect, ui.camera.zoom * wheelZoomFactor(delta, event.ctrlKey));
      if (next.zoom === ui.camera.zoom) return; // Already at the clamp: keep the camera reference.
      actions.setCamera(next);
      updatePointerWorld(event.clientX, event.clientY);
    };

    const canHoldSpace = (target: EventTarget | null) => {
      if (useBoardStore.getState().ui.editingNoteId !== null) return false;
      if (isUiOrEditorTarget(target) || isTextEntryTarget(target)) return false;
      return !isDialogActive(target, doc);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isSpaceKey(event)) {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (!canHoldSpace(event.target)) return;
        event.preventDefault(); // Space would scroll the page or activate a focused card.
        setSpace(true);
        return;
      }
      if (event.key === 'Escape' && active) {
        // Controls handle Escape for shared state; the viewport only drops its own gesture.
        endGesture();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (isSpaceKey(event)) setSpace(false);
    };

    const onBlur = () => {
      setSpace(false);
      endGesture();
    };

    const onVisibilityChange = () => {
      if (doc.visibilityState === 'hidden') onBlur();
    };

    root.addEventListener('pointerdown', onPointerDown, { capture: true });
    root.addEventListener('pointermove', onPointerMove, { capture: true });
    root.addEventListener('pointerup', onPointerUp, { capture: true });
    root.addEventListener('pointercancel', onPointerCancel, { capture: true });
    root.addEventListener('lostpointercapture', onPointerCancel);
    root.addEventListener('pointerleave', onPointerLeave);
    root.addEventListener('click', onClickCapture, { capture: true });
    root.addEventListener('auxclick', onClickCapture, { capture: true });
    root.addEventListener('wheel', onWheel, { passive: false });
    win.addEventListener('keydown', onKeyDown);
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('blur', onBlur);
    doc.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      endGesture();
      root.removeEventListener('pointerdown', onPointerDown, { capture: true });
      root.removeEventListener('pointermove', onPointerMove, { capture: true });
      root.removeEventListener('pointerup', onPointerUp, { capture: true });
      root.removeEventListener('pointercancel', onPointerCancel, { capture: true });
      root.removeEventListener('lostpointercapture', onPointerCancel);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('click', onClickCapture, { capture: true });
      root.removeEventListener('auxclick', onClickCapture, { capture: true });
      root.removeEventListener('wheel', onWheel);
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  let cursor: Cursor = 'default';
  if (phase === 'panning') cursor = 'grabbing';
  else if (spaceHeld || tool === 'pan') cursor = 'grab';
  else if (tool === 'connect') cursor = 'crosshair';

  const worldStyle = {
    transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
  };

  return (
    <ViewportApiProvider api={api}>
      <div
        ref={rootRef}
        className="pb-viewport"
        data-testid="viewport"
        data-tool={tool}
        data-cursor={cursor}
        data-gesture={phase}
      >
        <div className="pb-viewport__layer" data-layer="background">
          {props.background}
        </div>
        <div className="pb-viewport__world" data-layer="notes" style={worldStyle}>
          {props.notes}
        </div>
        <div className="pb-viewport__layer" data-layer="connections">
          {props.connections}
        </div>
        <div className="pb-viewport__world" data-layer="fasteners" style={worldStyle}>
          {props.fasteners}
        </div>
        <div className="pb-viewport__layer" data-layer="chrome">
          {props.chrome}
        </div>
      </div>
    </ViewportApiProvider>
  );
}
