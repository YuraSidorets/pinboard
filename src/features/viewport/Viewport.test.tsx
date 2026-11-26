import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM, useBoardStore, useViewportApi } from '@/core';
import type { Camera, Rect, ViewportApi } from '@/core';
import { makeTestBoard, resetTestStore } from '@/core/testing';
import { Viewport } from './Viewport';

const RECT: Rect = { left: 120, top: 80, width: 1000, height: 700 };

let apiRef: ViewportApi | null = null;
function ApiProbe() {
  apiRef = useViewportApi();
  return null;
}

const cardDown = vi.fn();
const cardClick = vi.fn();

function setRect(rect: Rect) {
  const el = screen.getByTestId('viewport');
  el.getBoundingClientRect = () =>
    ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON: () => rect }) as DOMRect;
}

function renderViewport(camera: Camera = { x: 0, y: 0, zoom: 1 }) {
  resetTestStore(makeTestBoard(), camera);
  render(
    <Viewport
      background={<div data-testid="bg" />}
      notes={
        <>
          <div data-board-interactive data-testid="card" onPointerDown={cardDown} onClick={cardClick}>
            <span data-testid="card-text">Alpha</span>
          </div>
          <textarea data-board-editor data-testid="editor" />
        </>
      }
      connections={<svg data-testid="svg" />}
      fasteners={<div data-testid="pin" />}
      chrome={
        <div data-board-ui data-testid="toolbar">
          <ApiProbe />
          <button type="button" data-testid="tool-button">Tool</button>
        </div>
      }
    />,
  );
  setRect(RECT);
  return screen.getByTestId('viewport');
}

const cam = () => useBoardStore.getState().ui.camera;
const ui = () => useBoardStore.getState().ui;

function down(el: Element, x: number, y: number, button = 0, pointerId = 1) {
  return fireEvent.pointerDown(el, { button, buttons: 1 << button, clientX: x, clientY: y, pointerId });
}
function move(el: Element, x: number, y: number, pointerId = 1) {
  return fireEvent.pointerMove(el, { clientX: x, clientY: y, pointerId });
}
function up(el: Element, x: number, y: number, button = 0, pointerId = 1) {
  return fireEvent.pointerUp(el, { button, clientX: x, clientY: y, pointerId });
}
function wheel(el: Element, x: number, y: number, deltaY: number, init: Partial<WheelEventInit> = {}) {
  return fireEvent.wheel(el, { clientX: x, clientY: y, deltaY, deltaMode: 0, cancelable: true, bubbles: true, ...init });
}

beforeEach(() => {
  cardDown.mockReset();
  cardClick.mockReset();
  apiRef = null;
});

describe('Viewport layers', () => {
  it('renders five layers in contract order with one shared world transform', () => {
    const root = renderViewport({ x: -120.5, y: 30, zoom: 1.5 });
    const layers = Array.from(root.children).map((c) => c.getAttribute('data-layer'));
    expect(layers).toEqual(['background', 'notes', 'connections', 'fasteners', 'chrome']);
    const notes = root.querySelector<HTMLElement>('[data-layer="notes"]');
    const fasteners = root.querySelector<HTMLElement>('[data-layer="fasteners"]');
    expect(notes?.style.transform).toBe('translate(-120.5px, 30px) scale(1.5)');
    expect(fasteners?.style.transform).toBe(notes?.style.transform);
    expect(notes?.className).toBe('pb-viewport__world');
    for (const name of ['background', 'connections', 'chrome']) {
      expect(root.querySelector(`[data-layer="${name}"]`)?.className).toBe('pb-viewport__layer');
    }
    expect(screen.getByTestId('svg').parentElement?.getAttribute('data-layer')).toBe('connections');
  });

  it('updates the transform when the camera changes', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.setCamera({ x: 5, y: -7, zoom: 2 }));
    expect(root.querySelector<HTMLElement>('[data-layer="fasteners"]')?.style.transform).toBe(
      'translate(5px, -7px) scale(2)',
    );
  });
});

describe('ViewportApi', () => {
  it('uses a fresh DOM rect and the latest camera on every call (T01)', () => {
    renderViewport({ x: -50, y: 20, zoom: 2 });
    const api = apiRef;
    if (!api) throw new Error('api missing');
    expect(api.getRect()).toEqual(RECT);
    for (const zoom of [0.1, 0.5, 1, 2.5, 4]) {
      act(() => useBoardStore.getState().actions.setCamera({ x: -321, y: 44, zoom }));
      const world = { x: 123.25, y: -987.5 };
      const client = api.worldToClient(world);
      const back = api.clientToWorld(client);
      expect(back.x).toBeCloseTo(world.x, 9);
      expect(back.y).toBeCloseTo(world.y, 9);
    }
    act(() => useBoardStore.getState().actions.setCamera({ x: 10, y: 20, zoom: 2 }));
    expect(api.clientToWorld({ x: 130, y: 100 })).toEqual({ x: 0, y: 0 });
    // Move the viewport on the page without re-rendering: same api object sees the new rect.
    setRect({ left: 300, top: 200, width: 500, height: 400 });
    expect(api.clientToWorld({ x: 310, y: 220 })).toEqual({ x: 0, y: 0 });
    expect(api.worldToClient({ x: 5, y: 5 })).toEqual({ x: 320, y: 230 });
  });
});

describe('wheel zoom (T01, T05)', () => {
  it('zooms around the cursor with an offset viewport and prevents page scroll', () => {
    const root = renderViewport({ x: -40, y: 25, zoom: 1 });
    const api = apiRef;
    if (!api) throw new Error('api missing');
    const cursor = { x: 777, y: 333 };
    const before = api.clientToWorld(cursor);
    const notPrevented = wheel(screen.getByTestId('card-text'), cursor.x, cursor.y, -100);
    expect(notPrevented).toBe(false);
    expect(cam().zoom).toBeGreaterThan(1);
    const after = api.clientToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    wheel(root, cursor.x, cursor.y, 100);
    expect(cam().zoom).toBeCloseTo(1, 12);
  });

  it('clamps zoom and keeps the cursor anchor at the clamp', () => {
    const root = renderViewport({ x: 100, y: -60, zoom: 3.9 });
    const api = apiRef;
    if (!api) throw new Error('api missing');
    const cursor = { x: 200, y: 600 };
    const before = api.clientToWorld(cursor);
    for (let i = 0; i < 30; i += 1) wheel(root, cursor.x, cursor.y, -120);
    expect(cam().zoom).toBe(MAX_ZOOM);
    const after = api.clientToWorld(cursor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    const atMax = cam();
    wheel(root, cursor.x, cursor.y, -120);
    expect(cam()).toBe(atMax); // No new camera reference at the clamp.
    for (let i = 0; i < 200; i += 1) wheel(root, cursor.x, cursor.y, 120);
    expect(cam().zoom).toBe(MIN_ZOOM);
  });

  it('normalizes line-mode deltas to the same zoom as the pixel equivalent', () => {
    const root = renderViewport();
    wheel(root, 500, 400, 3, { deltaMode: 1 });
    const lineZoom = cam().zoom;
    act(() => useBoardStore.getState().actions.setCamera({ x: 0, y: 0, zoom: 1 }));
    wheel(root, 500, 400, 48);
    expect(cam().zoom).toBeCloseTo(lineZoom, 12);
  });

  it('does not zoom or prevent scrolling over UI or an editor', () => {
    renderViewport();
    expect(wheel(screen.getByTestId('tool-button'), 500, 400, -100)).toBe(true);
    expect(wheel(screen.getByTestId('editor'), 500, 400, -100)).toBe(true);
    expect(cam()).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('does not create history entries', () => {
    const root = renderViewport();
    wheel(root, 500, 400, -100);
    down(root, 500, 400, 1);
    move(root, 550, 420);
    up(root, 550, 420, 1);
    expect(useBoardStore.getState().history.past).toHaveLength(0);
  });
});

describe('pan gestures (T05, E12)', () => {
  it('middle drag starting on a card pans by the exact screen delta and never reaches the card', () => {
    const root = renderViewport({ x: -500, y: -300, zoom: 0.5 });
    const card = screen.getByTestId('card-text');
    expect(down(card, 400, 300, 1)).toBe(false); // prevented: no autoscroll
    expect(cardDown).not.toHaveBeenCalled();
    expect(root.hasPointerCapture(1)).toBe(true);
    expect(root.dataset.gesture).toBe('panning');
    expect(root.dataset.cursor).toBe('grabbing');
    move(root, 401, 302);
    move(root, 437.5, 250);
    expect(cam()).toEqual({ x: -462.5, y: -350, zoom: 0.5 });
    up(root, 437.5, 250, 1);
    expect(root.hasPointerCapture(1)).toBe(false);
    expect(root.dataset.gesture).toBe('idle');
    move(root, 600, 600);
    expect(cam()).toEqual({ x: -462.5, y: -350, zoom: 0.5 });
    fireEvent.click(card);
    expect(cardClick).not.toHaveBeenCalled(); // click after a pan is suppressed once
    fireEvent.click(card);
    expect(cardClick).toHaveBeenCalledTimes(1);
  });

  it('Space + primary pans from a card; keyup and blur reset the modifier', () => {
    const root = renderViewport();
    const card = screen.getByTestId('card');
    const notPrevented = fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    expect(notPrevented).toBe(false);
    expect(root.dataset.cursor).toBe('grab');
    down(card, 100, 100);
    expect(cardDown).not.toHaveBeenCalled();
    move(root, 130, 90);
    up(root, 130, 90);
    expect(cam()).toEqual({ x: 30, y: -10, zoom: 1 });
    fireEvent.keyUp(document.body, { code: 'Space', key: ' ' });
    expect(root.dataset.cursor).toBe('default');
    down(card, 100, 100);
    expect(cardDown).toHaveBeenCalledTimes(1);
    up(root, 100, 100);

    fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(root.dataset.cursor).toBe('default');
  });

  it('ignores Space in editors, UI, while editing a note and in dialogs', () => {
    const root = renderViewport();
    expect(fireEvent.keyDown(screen.getByTestId('editor'), { code: 'Space', key: ' ' })).toBe(true);
    expect(fireEvent.keyDown(screen.getByTestId('tool-button'), { code: 'Space', key: ' ' })).toBe(true);
    expect(fireEvent.keyDown(document.body, { code: 'Space', key: ' ', ctrlKey: true })).toBe(true);
    act(() => useBoardStore.getState().actions.setEditingNote('a'));
    expect(fireEvent.keyDown(document.body, { code: 'Space', key: ' ' })).toBe(true);
    act(() => useBoardStore.getState().actions.setEditingNote(null));
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    expect(fireEvent.keyDown(document.body, { code: 'Space', key: ' ' })).toBe(true);
    dialog.remove();
    expect(root.dataset.cursor).toBe('default');
    down(screen.getByTestId('card'), 10, 10);
    expect(cardDown).toHaveBeenCalledTimes(1);
  });

  it('hand tool primary pans from a card with no card gesture', () => {
    const root = renderViewport({ x: -10, y: -20, zoom: 1 });
    act(() => useBoardStore.getState().actions.setTool('pan'));
    expect(root.dataset.cursor).toBe('grab');
    down(screen.getByTestId('card'), 50, 50);
    expect(cardDown).not.toHaveBeenCalled();
    move(root, 40, 70);
    up(root, 40, 70);
    expect(cam()).toEqual({ x: -20, y: 0, zoom: 1 });
  });

  it('never claims presses on UI or an editor', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.setTool('pan'));
    expect(down(screen.getByTestId('tool-button'), 10, 10, 1)).toBe(true);
    expect(down(screen.getByTestId('editor'), 10, 10, 0)).toBe(true);
    expect(root.hasPointerCapture(1)).toBe(false);
    move(root, 100, 100);
    expect(cam()).toEqual({ x: 0, y: 0, zoom: 1 });
  });

  it('leaves a plain primary press on a card to the notes feature', () => {
    const root = renderViewport();
    down(screen.getByTestId('card-text'), 100, 100);
    expect(cardDown).toHaveBeenCalledTimes(1);
    expect(root.hasPointerCapture(1)).toBe(false);
    move(root, 200, 200);
    up(root, 200, 200);
    expect(cam()).toEqual({ x: 0, y: 0, zoom: 1 });
  });
});

describe('blank surface primary press', () => {
  it('clears selection on a click below the 4px threshold without panning', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.select({ kind: 'note', id: 'a' }));
    expect(down(root, 300, 300)).toBe(true); // not prevented: editors may blur
    expect(root.hasPointerCapture(1)).toBe(true);
    move(root, 302, 302); // 2.83px
    up(root, 302, 302);
    expect(cam()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(ui().selection).toBeNull();
    expect(root.hasPointerCapture(1)).toBe(false);
  });

  it('pans after the threshold with the full delta and keeps selection', () => {
    const root = renderViewport({ x: -1000, y: -2000, zoom: 2 });
    act(() => useBoardStore.getState().actions.select({ kind: 'note', id: 'a' }));
    down(screen.getByTestId('bg'), 300, 300);
    move(root, 303, 300);
    expect(cam()).toEqual({ x: -1000, y: -2000, zoom: 2 });
    expect(root.dataset.gesture).toBe('pressing');
    move(root, 305, 300);
    expect(cam()).toEqual({ x: -995, y: -2000, zoom: 2 });
    expect(root.dataset.gesture).toBe('panning');
    move(root, 290, 330);
    up(root, 290, 330);
    expect(cam()).toEqual({ x: -1010, y: -1970, zoom: 2 });
    expect(ui().selection).toEqual({ kind: 'note', id: 'a' });
  });

  it('clears a pending connection but keeps connect mode', () => {
    const root = renderViewport();
    act(() => {
      const { actions } = useBoardStore.getState();
      actions.setTool('connect');
      actions.chooseConnectEndpoint('a');
    });
    expect(ui().connectFromId).toBe('a');
    down(root, 300, 300);
    up(root, 300, 300);
    expect(ui().connectFromId).toBeNull();
    expect(ui().tool).toBe('connect');
  });

  it('ignores secondary button presses', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.select({ kind: 'note', id: 'a' }));
    down(root, 300, 300, 2);
    up(root, 300, 300, 2);
    expect(ui().selection).toEqual({ kind: 'note', id: 'a' });
    expect(root.hasPointerCapture(1)).toBe(false);
  });
});

describe('cancellation', () => {
  it.each([
    ['pointercancel', (root: HTMLElement) => fireEvent.pointerCancel(root, { pointerId: 1 })],
    ['lostpointercapture', (root: HTMLElement) => fireEvent.lostPointerCapture(root, { pointerId: 1 })],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' })],
    ['window blur', () => act(() => void window.dispatchEvent(new Event('blur')))],
  ])('%s ends a pan without further movement or click action', (_name, cancel) => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.select({ kind: 'note', id: 'a' }));
    down(root, 100, 100);
    move(root, 120, 100);
    expect(cam().x).toBe(20);
    cancel(root);
    expect(root.dataset.gesture).toBe('idle');
    move(root, 200, 100);
    up(root, 200, 100);
    expect(cam().x).toBe(20);
    expect(ui().selection).toEqual({ kind: 'note', id: 'a' });
  });

  it('Escape before the threshold cancels the blank click', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.select({ kind: 'note', id: 'a' }));
    down(root, 100, 100);
    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });
    expect(root.hasPointerCapture(1)).toBe(false);
    up(root, 100, 100);
    expect(ui().selection).toEqual({ kind: 'note', id: 'a' });
  });

  it('ignores a second pointer during a gesture', () => {
    const root = renderViewport();
    down(root, 100, 100, 1, 1);
    down(screen.getByTestId('card'), 400, 400, 0, 2);
    move(root, 500, 500, 2);
    up(root, 500, 500, 0, 2);
    expect(cam()).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(root.dataset.gesture).toBe('panning');
    move(root, 110, 105, 1);
    up(root, 110, 105, 1, 1);
    expect(cam()).toEqual({ x: 10, y: 5, zoom: 1 });
  });
});

describe('connect mode pointer tracking', () => {
  it('updates pointerWorld in world coordinates and clears it on leave', () => {
    const root = renderViewport({ x: 20, y: 10, zoom: 2 });
    move(root, 520, 290);
    expect(ui().pointerWorld).toBeNull(); // select mode: no tracking
    act(() => useBoardStore.getState().actions.setTool('connect'));
    expect(root.dataset.cursor).toBe('crosshair');
    move(screen.getByTestId('card'), 520, 290);
    expect(ui().pointerWorld).toEqual({ x: (520 - 120 - 20) / 2, y: (290 - 80 - 10) / 2 });
    fireEvent.pointerLeave(root, { pointerId: 1 });
    expect(ui().pointerWorld).toBeNull();
    expect(useBoardStore.getState().history.past).toHaveLength(0);
  });

  it('keeps pointerWorld under the cursor while panning and zooming', () => {
    const root = renderViewport();
    act(() => useBoardStore.getState().actions.setTool('connect'));
    down(root, 500, 400, 1);
    move(root, 540, 400);
    expect(ui().pointerWorld).toEqual({ x: 500 - 120, y: 400 - 80 - 0 - 0 });
    up(root, 540, 400, 1);
    wheel(root, 540, 400, -100);
    const p = ui().pointerWorld;
    expect(p?.x).toBeCloseTo(380, 9);
    expect(p?.y).toBeCloseTo(320, 9);
  });
});
