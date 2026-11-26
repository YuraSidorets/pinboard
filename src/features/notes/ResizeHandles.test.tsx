import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LIMITS, getNoteCorners, getPinWorld, makeEmptyBoard, rotateAround, useBoardStore } from '@/core';
import type { BoardDocument, Camera, Note, Vec2 } from '@/core';
import { makeTestConnection, makeTestTextNote, resetTestStore, TEST_VIEWPORT_RECT, TestViewport } from '@/core/testing';
import { FastenersLayer, NotesLayer } from './index';
import { RESIZE_HANDLES } from './resize-geometry';

const state = () => useBoardStore.getState();
const card = (id: string) => screen.getByTestId(`note-${id}`);
const pin = (id: string) => screen.getByTestId(`fastener-${id}`);
const handle = (name: string, id = 'r') => screen.getByTestId(`resize-${name}-${id}`);
const note = (id = 'r') => state().document.notes.find((n) => n.id === id)!;

function renderBoard(document: BoardDocument, camera?: Camera, selectId: string | null = 'r') {
  resetTestStore(document, camera);
  if (selectId) state().actions.select({ kind: 'note', id: selectId });
  return render(
    <TestViewport>
      <NotesLayer />
      <FastenersLayer />
    </TestViewport>,
  );
}

function boardWith(...notes: Note[]): BoardDocument {
  return { ...makeEmptyBoard('Test'), notes };
}

function toClient(p: Vec2) {
  const { camera } = state().ui;
  return {
    clientX: TEST_VIEWPORT_RECT.left + camera.x + p.x * camera.zoom,
    clientY: TEST_VIEWPORT_RECT.top + camera.y + p.y * camera.zoom,
  };
}

type At = { clientX: number; clientY: number };
const down = (el: Element, at: At, extra: Record<string, unknown> = {}) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, isPrimary: true, ...at, ...extra });
const move = (el: Element, at: At) => fireEvent.pointerMove(el, { pointerId: 1, ...at });
const up = (el: Element, at: At) => fireEvent.pointerUp(el, { pointerId: 1, button: 0, ...at });
const shift = (at: At, dx: number, dy: number): At => ({ clientX: at.clientX + dx, clientY: at.clientY + dy });

const rotated = () =>
  makeTestTextNote({ id: 'r', x: 100, y: 50, width: 240, height: 160, rotationDeg: 30, anchor: { u: 0.5, v: 0.08 } });

describe('handle visibility', () => {
  it('shows eight labeled handles on the selected card only', () => {
    const other = makeTestTextNote({ id: 'o', x: 600 });
    renderBoard(boardWith(rotated(), other));
    for (const name of RESIZE_HANDLES) {
      expect(handle(name)).toHaveAttribute('data-board-interactive');
    }
    expect(screen.getAllByRole('button', { name: /^Resize from/ })).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Resize from bottom-right corner' })).toBe(handle('se'));
    expect(screen.queryByTestId('resize-frame-o')).toBeNull();

    act(() => state().actions.select({ kind: 'note', id: 'o' }));
    expect(screen.queryByTestId('resize-frame-r')).toBeNull();
    expect(screen.getByTestId('resize-frame-o')).toBeInTheDocument();

    act(() => state().actions.select(null));
    expect(screen.queryAllByRole('button', { name: /^Resize from/ })).toHaveLength(0);
  });

  it('hides handles outside select mode and while the card is edited', () => {
    renderBoard(boardWith(rotated()));
    act(() => state().actions.setTool('connect'));
    expect(screen.queryByTestId('resize-frame-r')).toBeNull();
    act(() => {
      state().actions.setTool('select');
      state().actions.select({ kind: 'note', id: 'r' });
    });
    expect(screen.getByTestId('resize-frame-r')).toBeInTheDocument();
    act(() => state().actions.setEditingNote('r'));
    expect(screen.queryByTestId('resize-frame-r')).toBeNull();
  });

  it('places the frame in the card rotated frame with screen-sized handles and rotated cursors', () => {
    renderBoard(boardWith(rotated()), { x: 0, y: 0, zoom: 2 });
    const frame = screen.getByTestId('resize-frame-r');
    const c = card('r');
    for (const prop of ['left', 'top', 'width', 'height', 'transform', 'transformOrigin'] as const) {
      expect(frame.style[prop]).toBe(c.style[prop]);
    }
    expect(frame.style.getPropertyValue('--pb-inv-zoom')).toBe('0.5');
    // Rotation 30: the right edge points 30° below horizontal, nearer the diagonal.
    expect(handle('e').style.cursor).toBe('nwse-resize');
    expect(handle('se').style.cursor).toBe('ns-resize');
    expect(handle('n').style.cursor).toBe('nesw-resize');
  });
});

describe('resize drag', () => {
  it('drags the bottom-right handle at zoom 2 on a rotated card, keeps the top-left corner fixed and commits once', () => {
    const doc = { ...boardWith(rotated(), makeTestTextNote({ id: 'b', x: 700, y: 400 })) };
    doc.connections = [makeTestConnection('r', 'b', { id: 'rb' })];
    renderBoard(doc, { x: 20, y: 10, zoom: 2 });
    const start = note();
    const [tl0, , br0] = getNoteCorners(start);
    const el = handle('se');
    const at = toClient(br0!);
    down(el, at);
    expect(el.hasPointerCapture(1)).toBe(true);
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'r' });

    // Below the threshold: no preview.
    move(el, shift(at, 2, 1));
    expect(state().ui.dragPreview).toBeNull();

    // Client (60, 40) at zoom 2 = world (30, 20). Local delta for rotation 30:
    // x' = 30cos30 + 20sin30, y' = -30sin30 + 20cos30.
    const rad = Math.PI / 6;
    const lx = 30 * Math.cos(rad) + 20 * Math.sin(rad);
    const ly = -30 * Math.sin(rad) + 20 * Math.cos(rad);
    const end = shift(at, 60, 40);
    move(el, end);
    const preview = state().ui.dragPreview!;
    expect(preview.noteId).toBe('r');
    expect(preview.width).toBeCloseTo(240 + lx, 9);
    expect(preview.height).toBeCloseTo(160 + ly, 9);
    // Live preview: paper and fastener follow, the document does not change yet.
    // CSS serializes lengths with three decimals.
    expect(parseFloat(card('r').style.width)).toBeCloseTo(240 + lx, 2);
    const effective = { ...start, ...preview };
    const pinNow = getPinWorld(effective);
    expect(parseFloat(pin('r').style.left)).toBeCloseTo(pinNow.x, 2);
    expect(parseFloat(pin('r').style.top)).toBeCloseTo(pinNow.y, 2);
    expect(state().document.notes[0]).toBe(start);
    expect(state().history.past).toHaveLength(0);

    up(el, end);
    expect(state().ui.dragPreview).toBeNull();
    expect(el.hasPointerCapture(1)).toBe(false);
    expect(state().history.past).toHaveLength(1);
    const after = note();
    expect(after.width).toBeCloseTo(240 + lx, 9);
    expect(after.height).toBeCloseTo(160 + ly, 9);
    const [tl1, , br1] = getNoteCorners(after);
    expect(tl1!.x).toBeCloseTo(tl0!.x, 9);
    expect(tl1!.y).toBeCloseTo(tl0!.y, 9);
    // The dragged corner landed under the pointer.
    expect(br1!.x).toBeCloseTo(br0!.x + 30, 9);
    expect(br1!.y).toBeCloseTo(br0!.y + 20, 9);

    act(() => state().actions.undo());
    expect(note()).toMatchObject({ x: 100, y: 50, width: 240, height: 160 });
  });

  it('a press on a handle does not move the card, and a click without movement adds no history', () => {
    renderBoard(boardWith(rotated()));
    const el = handle('w');
    const at = toClient(getNoteCorners(note())[0]!);
    down(el, at);
    up(el, at);
    expect(state().history.past).toHaveLength(0);
    expect(state().ui.dragPreview).toBeNull();

    down(el, at);
    move(el, shift(at, -30, 0));
    // The preview carries a size: this is a resize, not a card move.
    expect(state().ui.dragPreview?.width).toBeGreaterThan(240);
    up(el, shift(at, -30, 0));
    expect(state().history.past).toHaveLength(1);
    expect(card('r').hasPointerCapture(1)).toBe(false);
  });

  it('clamps to the minimum size and keeps the opposite corner fixed', () => {
    const r = makeTestTextNote({ id: 'r', x: 100, y: 50, width: 240, height: 160, rotationDeg: -90, anchor: { u: 0.2, v: 0.7 } });
    renderBoard(boardWith(r), { x: 0, y: 0, zoom: 1 });
    const [, tr0, , bl0] = getNoteCorners(note());
    const el = handle('sw');
    const at = toClient(bl0!);
    down(el, at);
    // Past the top-right corner along the card's own diagonal: far below the minimum size.
    const beyond = rotateAround({ x: 500, y: -500 }, { x: 0, y: 0 }, -90);
    const target = toClient({ x: tr0!.x + beyond.x, y: tr0!.y + beyond.y });
    move(el, target);
    up(el, target);
    const after = note();
    expect(after.width).toBe(LIMITS.minDimension);
    expect(after.height).toBe(LIMITS.minDimension);
    const [, tr1] = getNoteCorners(after);
    expect(tr1!.x).toBeCloseTo(tr0!.x, 9);
    expect(tr1!.y).toBeCloseTo(tr0!.y, 9);
    expect(state().history.past).toHaveLength(1);
  });

  it('dragging back to the start creates no history entry', () => {
    renderBoard(boardWith(rotated()), { x: 0, y: 0, zoom: 2 });
    const el = handle('se');
    const at = toClient(getNoteCorners(note())[2]!);
    down(el, at);
    move(el, shift(at, 40, 40));
    move(el, at);
    up(el, at);
    expect(state().history.past).toHaveLength(0);
    expect(state().ui.dragPreview).toBeNull();
  });

  it('ignores non-primary buttons and leaves them to the viewport', () => {
    renderBoard(boardWith(rotated()));
    const el = handle('se');
    const at = toClient(getNoteCorners(note())[2]!);
    down(el, at, { button: 1 });
    move(el, shift(at, 40, 40));
    expect(el.hasPointerCapture(1)).toBe(false);
    expect(state().ui.dragPreview).toBeNull();
  });

  it.each([
    ['pointercancel', (el: Element) => fireEvent.pointerCancel(el, { pointerId: 1 })],
    ['lost pointer capture', (el: Element) => fireEvent.lostPointerCapture(el, { pointerId: 1 })],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['window blur', () => fireEvent.blur(window)],
    ['tool change', () => act(() => state().actions.setTool('pan'))],
    ['cancelInteraction', () => act(() => state().actions.cancelInteraction())],
  ])('cancels a resize without commit on %s', (_name, cancel) => {
    renderBoard(boardWith(rotated()), { x: 0, y: 0, zoom: 2 });
    const el = handle('se');
    const at = toClient(getNoteCorners(note())[2]!);
    down(el, at);
    move(el, shift(at, 50, 30));
    expect(state().ui.dragPreview).not.toBeNull();
    const before = state().document;
    cancel(el);
    expect(state().ui.dragPreview).toBeNull();
    expect(el.isConnected ? el.hasPointerCapture(1) : false).toBe(false);
    expect(card('r').style.width).toBe('240px');
    // Later events from the same pointer do nothing.
    move(el, shift(at, 90, 90));
    up(el, shift(at, 90, 90));
    expect(state().ui.dragPreview).toBeNull();
    expect(state().document).toBe(before);
    expect(state().history.past).toHaveLength(0);
  });

  it('inspector-style updateNote still resizes from the top-left', () => {
    renderBoard(boardWith(rotated()));
    act(() => void state().actions.updateNote('r', { width: 300 }));
    expect(note()).toMatchObject({ x: 100, y: 50, width: 300 });
    expect(screen.getByTestId('resize-frame-r').style.width).toBe('300px');
  });
});
