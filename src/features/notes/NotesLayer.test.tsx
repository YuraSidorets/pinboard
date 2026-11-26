import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getNotifications, getPinWorld, makeEmptyBoard, useBoardStore } from '@/core';
import type { BoardDocument, Camera, Note } from '@/core';
import {
  makeTestBoard,
  makeTestImageNote,
  makeTestTextNote,
  resetTestStore,
  TEST_VIEWPORT_RECT,
  TestViewport,
} from '@/core/testing';
import { FastenersLayer, NotesLayer } from './index';

const state = () => useBoardStore.getState();
const card = (id: string) => screen.getByTestId(`note-${id}`);
const pin = (id: string) => screen.getByTestId(`fastener-${id}`);

function renderBoard(document: BoardDocument, camera?: Camera) {
  resetTestStore(document, camera);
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

/** Client point for a world point under the current store camera. */
function toClient(x: number, y: number) {
  const { camera } = state().ui;
  return {
    clientX: TEST_VIEWPORT_RECT.left + camera.x + x * camera.zoom,
    clientY: TEST_VIEWPORT_RECT.top + camera.y + y * camera.zoom,
  };
}

const down = (el: Element, at: { clientX: number; clientY: number }, extra: Record<string, unknown> = {}) =>
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, isPrimary: true, ...at, ...extra });
const move = (el: Element, at: { clientX: number; clientY: number }) =>
  fireEvent.pointerMove(el, { pointerId: 1, ...at });
const up = (el: Element, at: { clientX: number; clientY: number }) =>
  fireEvent.pointerUp(el, { pointerId: 1, button: 0, ...at });

function click(el: Element, at = { clientX: 300, clientY: 300 }) {
  down(el, at);
  up(el, at);
}

describe('rendering', () => {
  it('renders cards in document order with position, size and colors', () => {
    const a = makeTestTextNote({ id: 'a', x: 10, y: 20, width: 200, height: 120, text: 'First\nline two', paperColor: '#AABBCC', textColor: '#112233' });
    const b = makeTestTextNote({ id: 'b', x: 300, y: 40, paperStyle: 'sticky', text: 'Second' });
    const c = makeTestTextNote({ id: 'c', x: 600, y: 40, paperStyle: 'index', text: 'Third' });
    renderBoard(boardWith(a, b, c));
    const layer = screen.getByTestId('notes-layer');
    const ids = Array.from(layer.querySelectorAll('[data-note-id]')).map((el) => el.getAttribute('data-note-id'));
    expect(ids).toEqual(['a', 'b', 'c']);
    const el = card('a');
    expect(el.style.left).toBe('10px');
    expect(el.style.top).toBe('20px');
    expect(el.style.width).toBe('200px');
    expect(el.style.height).toBe('120px');
    expect(el.style.getPropertyValue('--pb-paper')).toBe('#AABBCC');
    expect(el.style.getPropertyValue('--pb-ink')).toBe('#112233');
    expect(el).toHaveTextContent('First line two');
    expect(el).toHaveClass('pb-note--paper');
    expect(card('b')).toHaveClass('pb-note--sticky');
    expect(card('c')).toHaveClass('pb-note--index');
    expect(el).toHaveAttribute('data-board-interactive');
    expect(pin('a')).toHaveAttribute('data-board-interactive');
    expect(screen.getByRole('group', { name: 'Index card: Third' })).toBe(card('c'));
  });

  it('rotates paper about the fastener anchor so paper and pin stay aligned', () => {
    for (const rotationDeg of [-170, -45, 0, 12.5, 90, 179]) {
      const note = makeTestTextNote({ id: 'r', x: 10, y: 20, width: 200, height: 100, rotationDeg, anchor: { u: 0.25, v: 0.1 } });
      const { unmount } = renderBoard(boardWith(note));
      const el = card('r');
      expect(el.style.transformOrigin).toBe('25% 10%');
      expect(el.style.transform).toBe(rotationDeg ? `rotate(${rotationDeg}deg)` : '');
      // The anchor point in the card is the rotation pivot, so it is fixed in
      // world space; the fastener is placed exactly there.
      const anchorWorld = { x: 10 + 200 * 0.25, y: 20 + 100 * 0.1 };
      expect(pin('r').style.left).toBe(`${anchorWorld.x}px`);
      expect(pin('r').style.top).toBe(`${anchorWorld.y}px`);
      expect(getPinWorld(note)).toEqual(anchorWorld);
      unmount();
    }
  });

  it('renders a photo card with a contained image, alt text and caption', () => {
    const photo = makeTestImageNote({ id: 'p', caption: 'Harbour, 1962' });
    renderBoard(boardWith(photo));
    const img = screen.getByRole('img', { name: 'test image' });
    expect(img).toHaveAttribute('src', photo.image.dataUrl);
    expect(img).toHaveClass('pb-note__image');
    expect(card('p')).toHaveTextContent('Harbour, 1962');
    expect(card('p')).toHaveAccessibleName('Photo: test image, caption: Harbour, 1962');
  });

  it('does not render an image URL that is not an embedded raster image', () => {
    const photo = makeTestImageNote({ id: 'p', image: { dataUrl: 'https://example.com/x.png', mime: 'image/png', alt: 'remote' } });
    renderBoard(boardWith(photo));
    expect(screen.queryByRole('img')).toBeNull();
    expect(card('p')).toHaveTextContent('Image unavailable');
  });

  it('resolves automatic fasteners from the material and keeps manual overrides', () => {
    const auto = makeTestTextNote({ id: 'auto' });
    const pinned = makeTestTextNote({ id: 'pinned', fastener: { kind: 'pin', color: '#123456' } });
    const magnet = makeTestTextNote({ id: 'magnet', fastener: { kind: 'magnet', color: '#654321' } });
    renderBoard(boardWith(auto, pinned, magnet));
    expect(pin('auto')).toHaveAttribute('data-fastener-kind', 'pin');
    expect(pin('pinned')).toHaveAttribute('data-fastener-kind', 'pin');
    expect(pin('magnet')).toHaveAttribute('data-fastener-kind', 'magnet');
    expect(pin('pinned').style.getPropertyValue('--pb-fastener')).toBe('#123456');

    act(() => void state().actions.updateAppearance({ material: 'magnetic' }));
    expect(pin('auto')).toHaveAttribute('data-fastener-kind', 'magnet');
    expect(pin('pinned')).toHaveAttribute('data-fastener-kind', 'pin');
    expect(pin('magnet')).toHaveAttribute('data-fastener-kind', 'magnet');

    act(() => void state().actions.updateAppearance({ material: 'cork' }));
    expect(pin('auto')).toHaveAttribute('data-fastener-kind', 'pin');
  });

  it('reflects store changes immediately and removes deleted cards and pins', () => {
    renderBoard(makeTestBoard());
    act(() => void state().actions.updateNote('a', { width: 300, paperColor: '#FF0000', fastener: { kind: 'magnet', color: '#00FF00' } }));
    expect(card('a').style.width).toBe('300px');
    expect(pin('a').style.left).toBe('150px');
    expect(pin('a')).toHaveAttribute('data-fastener-kind', 'magnet');
    act(() => {
      state().actions.select({ kind: 'note', id: 'a' });
      state().actions.removeSelected();
    });
    expect(screen.queryByTestId('note-a')).toBeNull();
    expect(screen.queryByTestId('fastener-a')).toBeNull();
    expect(card('b')).toBeInTheDocument();
  });
});

describe('select and drag', () => {
  it('selects on pointer down and shows the selection outline', () => {
    renderBoard(makeTestBoard());
    down(card('b'), toClient(450, 250));
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'b' });
    expect(card('b')).toHaveClass('is-selected');
    expect(card('b')).toHaveAttribute('aria-current', 'true');
    expect(pin('b')).toHaveClass('is-selected');
    up(card('b'), toClient(450, 250));
    expect(state().history.past).toHaveLength(0);
  });

  it.each([0.5, 1, 2])('drags with correct world deltas at zoom %s and commits once', (zoom) => {
    renderBoard(makeTestBoard(), { x: 120, y: -60, zoom });
    const el = card('a');
    const start = toClient(50, 50);
    down(el, start);
    expect(el.hasPointerCapture(1)).toBe(true);

    // Below the 4 CSS px threshold: no preview.
    move(el, { clientX: start.clientX + 3, clientY: start.clientY });
    expect(state().ui.dragPreview).toBeNull();

    move(el, { clientX: start.clientX + 10, clientY: start.clientY });
    expect(state().ui.dragPreview).toEqual({ noteId: 'a', x: 10 / zoom, y: 0 });

    const end = { clientX: start.clientX + 80, clientY: start.clientY + 40 };
    move(el, end);
    const expected = { x: 80 / zoom, y: 40 / zoom };
    expect(state().ui.dragPreview).toEqual({ noteId: 'a', ...expected });
    // Paper and fastener follow the same preview.
    expect(el.style.left).toBe(`${expected.x}px`);
    expect(pin('a').style.left).toBe(`${expected.x + 120}px`);
    expect(el).toHaveClass('is-dragging');
    expect(state().document.notes[0]).toMatchObject({ x: 0, y: 0 });
    expect(state().history.past).toHaveLength(0);

    up(el, end);
    expect(state().ui.dragPreview).toBeNull();
    expect(state().document.notes[0]).toMatchObject(expected);
    expect(state().history.past).toHaveLength(1);
    expect(el.hasPointerCapture(1)).toBe(false);
  });

  it('drags the note by its fastener', () => {
    renderBoard(makeTestBoard());
    const p = pin('b');
    const start = toClient(520, 212.8);
    down(p, start);
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'b' });
    move(p, { clientX: start.clientX - 30, clientY: start.clientY + 20 });
    expect(card('b').style.left).toBe('370px');
    expect(p.style.left).toBe('490px');
    up(p, { clientX: start.clientX - 30, clientY: start.clientY + 20 });
    expect(state().document.notes[1]).toMatchObject({ x: 370, y: 220 });
    expect(state().history.past).toHaveLength(1);
  });

  it('a click without movement creates no history entry', () => {
    renderBoard(makeTestBoard());
    click(card('a'));
    expect(state().history.past).toHaveLength(0);
  });

  it.each([
    ['pointercancel', (el: Element) => fireEvent.pointerCancel(el, { pointerId: 1 })],
    ['lost pointer capture', (el: Element) => fireEvent.lostPointerCapture(el, { pointerId: 1 })],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['window blur', () => fireEvent.blur(window)],
    ['tool change', () => act(() => state().actions.setTool('connect'))],
    ['cancelInteraction', () => act(() => state().actions.cancelInteraction())],
  ])('cancels a drag without commit on %s', (_name, cancel) => {
    renderBoard(makeTestBoard());
    const el = card('a');
    const start = toClient(50, 50);
    down(el, start);
    move(el, { clientX: start.clientX + 40, clientY: start.clientY + 40 });
    expect(state().ui.dragPreview).not.toBeNull();
    const before = state().document;
    cancel(el);
    expect(state().ui.dragPreview).toBeNull();
    expect(el.hasPointerCapture(1)).toBe(false);
    // Later events from the same pointer do nothing.
    move(el, { clientX: start.clientX + 90, clientY: start.clientY + 90 });
    up(el, { clientX: start.clientX + 90, clientY: start.clientY + 90 });
    expect(state().ui.dragPreview).toBeNull();
    expect(state().document).toBe(before);
    expect(state().history.past).toHaveLength(0);
  });

  it('ignores non-primary buttons and the hand tool', () => {
    renderBoard(makeTestBoard());
    down(card('a'), toClient(50, 50), { button: 1 });
    expect(state().ui.selection).toBeNull();
    expect(card('a').hasPointerCapture(1)).toBe(false);
    down(card('a'), toClient(50, 50), { button: 2 });
    expect(state().ui.selection).toBeNull();

    act(() => state().actions.setTool('pan'));
    down(pin('a'), toClient(120, 12.8));
    move(pin('a'), toClient(220, 112.8));
    expect(state().ui.selection).toBeNull();
    expect(state().ui.dragPreview).toBeNull();
  });
});

describe('connect mode', () => {
  function threeNotes() {
    return boardWith(
      makeTestTextNote({ id: 'a', x: 0, y: 0 }),
      makeTestTextNote({ id: 'b', x: 400, y: 0 }),
      makeTestTextNote({ id: 'c', x: 800, y: 0 }),
    );
  }

  it('clicking a card then a fastener creates a link and highlights the source', () => {
    renderBoard(threeNotes());
    act(() => state().actions.setTool('connect'));
    click(card('a'));
    expect(state().ui.connectFromId).toBe('a');
    expect(card('a')).toHaveClass('is-connect-source');
    expect(pin('a')).toHaveClass('is-connect-source');
    expect(state().ui.selection).toBeNull();

    click(pin('b'));
    expect(state().document.connections).toHaveLength(1);
    expect(state().document.connections[0]).toMatchObject({ from: 'a', to: 'b' });
    expect(state().ui.connectFromId).toBeNull();
    expect(state().ui.tool).toBe('connect');
    expect(card('a')).not.toHaveClass('is-connect-source');
  });

  it('does not drag in connect mode and does not choose after a drag', () => {
    renderBoard(threeNotes());
    act(() => state().actions.setTool('connect'));
    const el = card('a');
    const start = toClient(50, 50);
    down(el, start);
    move(el, { clientX: start.clientX + 50, clientY: start.clientY });
    up(el, { clientX: start.clientX + 50, clientY: start.clientY });
    expect(state().ui.dragPreview).toBeNull();
    expect(state().ui.connectFromId).toBeNull();
    expect(state().document.notes[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('notifies on a self-link and on a duplicate link, keeping the source', () => {
    renderBoard(threeNotes());
    act(() => state().actions.setTool('connect'));
    click(card('a'));
    click(pin('a'));
    expect(getNotifications().at(-1)).toMatchObject({ kind: 'error' });
    expect(getNotifications().at(-1)?.message).toMatch(/itself/);
    expect(state().ui.connectFromId).toBe('a');
    click(card('b'));
    expect(state().document.connections).toHaveLength(1);

    click(card('b'));
    click(card('a'));
    expect(getNotifications().at(-1)?.message).toMatch(/already connected/);
    expect(state().document.connections).toHaveLength(1);
    expect(state().ui.connectFromId).toBe('b');
  });

  it('Enter on a focused card chooses it as an endpoint', () => {
    renderBoard(threeNotes());
    act(() => state().actions.setTool('connect'));
    fireEvent.keyDown(card('b'), { key: 'Enter' });
    fireEvent.keyDown(card('c'), { key: 'Enter' });
    expect(state().document.connections[0]).toMatchObject({ from: 'b', to: 'c' });
  });
});

describe('editing', () => {
  it('double-click opens the editor; Ctrl+Enter commits once', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    expect(state().ui.editingNoteId).toBe('a');
    const editor = screen.getByRole('textbox', { name: 'Note text' });
    expect(editor).toHaveAttribute('data-board-editor');
    expect(editor).toHaveValue('Alpha');
    expect(editor).toHaveFocus();
    fireEvent.change(editor, { target: { value: 'Alpha\nwith a second line' } });
    // The document is untouched while typing.
    expect(state().document.notes[0]).toMatchObject({ text: 'Alpha' });
    fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
    expect(state().document.notes[0]).toMatchObject({ text: 'Alpha\nwith a second line' });
    expect(state().ui.editingNoteId).toBeNull();
    expect(state().history.past).toHaveLength(1);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(card('a')).toHaveFocus();
    expect(card('a')).toHaveTextContent('with a second line');
  });

  it('Cmd+Enter commits too', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    const editor = screen.getByRole('textbox', { name: 'Note text' });
    fireEvent.change(editor, { target: { value: 'Mac' } });
    fireEvent.keyDown(editor, { key: 'Enter', metaKey: true });
    expect(state().document.notes[0]).toMatchObject({ text: 'Mac' });
  });

  it('blur commits', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('b'));
    const editor = screen.getByRole('textbox', { name: 'Note text' });
    fireEvent.change(editor, { target: { value: 'Blurred' } });
    act(() => editor.blur());
    expect(state().document.notes[1]).toMatchObject({ text: 'Blurred' });
    expect(state().ui.editingNoteId).toBeNull();
    expect(state().history.past).toHaveLength(1);
  });

  it('Escape cancels without commit, including the following blur', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    const editor = screen.getByRole('textbox', { name: 'Note text' });
    fireEvent.change(editor, { target: { value: 'Discard me' } });
    fireEvent.keyDown(editor, { key: 'Escape' });
    fireEvent.blur(editor);
    expect(state().document.notes[0]).toMatchObject({ text: 'Alpha' });
    expect(state().ui.editingNoteId).toBeNull();
    expect(state().history.past).toHaveLength(0);
    expect(card('a')).toHaveFocus();
  });

  it('an unchanged edit creates no history entry', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    act(() => screen.getByRole('textbox').blur());
    expect(state().history.past).toHaveLength(0);
  });

  it('Enter on the focused card opens the editor and selects the card', () => {
    renderBoard(makeTestBoard());
    act(() => card('b').focus());
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'b' });
    fireEvent.keyDown(card('b'), { key: 'Enter' });
    expect(state().ui.editingNoteId).toBe('b');
    expect(screen.getByRole('textbox', { name: 'Note text' })).toHaveValue('Beta');
  });

  it('enforces the text length limit and keeps geometry fixed', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    const editor = screen.getByRole('textbox');
    expect(editor).toHaveAttribute('maxLength', '10000');
    fireEvent.change(editor, { target: { value: 'x'.repeat(10_050) } });
    fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
    const note = state().document.notes[0];
    expect(note.kind === 'text' && note.text.length).toBe(10_000);
    expect(note).toMatchObject({ x: 0, y: 0, width: 240, height: 160 });
  });

  it('editor events do not start a board drag or reach card key handling', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    const editor = screen.getByRole('textbox');
    down(editor, toClient(30, 40));
    move(editor, toClient(130, 140));
    up(editor, toClient(130, 140));
    expect(state().ui.dragPreview).toBeNull();
    expect(card('a').hasPointerCapture(1)).toBe(false);
    expect(state().ui.editingNoteId).toBe('a');
    fireEvent.keyDown(editor, { key: 'Enter' });
    fireEvent.doubleClick(editor);
    expect(screen.getByRole('textbox')).toBe(editor);
  });

  it('a tool change closes the editor without committing', () => {
    renderBoard(makeTestBoard());
    fireEvent.doubleClick(card('a'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Lost' } });
    act(() => state().actions.setTool('connect'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(state().document.notes[0]).toMatchObject({ text: 'Alpha' });
  });

  it('double-click does not open the editor outside select mode', () => {
    renderBoard(makeTestBoard());
    act(() => state().actions.setTool('connect'));
    fireEvent.doubleClick(card('a'));
    expect(state().ui.editingNoteId).toBeNull();
  });

  it('edits a photo caption with commit and cancel', () => {
    renderBoard(boardWith(makeTestImageNote({ id: 'p', caption: 'Old' })));
    act(() => card('p').focus());
    fireEvent.keyDown(card('p'), { key: 'Enter' });
    let editor = screen.getByRole('textbox', { name: 'Photo caption' });
    expect(editor).toHaveAttribute('maxLength', '2000');
    fireEvent.change(editor, { target: { value: 'New caption' } });
    fireEvent.keyDown(editor, { key: 'Enter', ctrlKey: true });
    expect(state().document.notes[0]).toMatchObject({ caption: 'New caption' });

    fireEvent.doubleClick(card('p'));
    editor = screen.getByRole('textbox', { name: 'Photo caption' });
    fireEvent.change(editor, { target: { value: 'Discarded' } });
    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(state().document.notes[0]).toMatchObject({ caption: 'New caption' });
    expect(state().history.past).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'test image' })).toBeInTheDocument();
  });
});
