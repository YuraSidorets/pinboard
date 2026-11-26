import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PAPER_COLOR, LIMITS, makeDemoBoard, makeEmptyBoard } from './defaults';
import { useBoardStore } from './store';
import { makeTestBoard, makeTestTextNote, resetTestStore, TINY_PNG_DATA_URL } from './testing';
import type { BoardDocument } from './types';

const state = () => useBoardStore.getState();
const actions = () => state().actions;

beforeEach(() => resetTestStore());

describe('T03 note commands', () => {
  it('adds a text note centered on the point with copied defaults, and selects it', () => {
    const r = actions().addTextNote({ x: 100, y: 100 });
    expect(r.ok).toBe(true);
    const note = state().document.notes[0]!;
    expect(note).toMatchObject({ kind: 'text', x: -20, y: 20, width: 240, height: 160, rotationDeg: 0, text: '' });
    expect(note.paperColor).toBe(DEFAULT_PAPER_COLOR);
    expect(note.fastener).toEqual({ kind: 'auto', color: '#B72E36' });
    expect(note.anchor).toEqual({ u: 0.5, v: 0.08 });
    expect(state().ui.selection).toEqual({ kind: 'note', id: note.id });
    expect(state().history.past).toHaveLength(1);
  });

  it('new notes copy defaults; changing defaults later leaves existing colors alone', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const first = state().document.notes[0]!;
    expect(actions().updateAppearance({ defaultPaperColor: '#112233' }).ok).toBe(true);
    expect(state().document.notes[0]!.paperColor).toBe(first.paperColor);
    actions().addTextNote({ x: 0, y: 0 });
    expect(state().document.notes[1]!.paperColor).toBe('#112233');
  });

  it('adds an image note with photo style and empty caption', () => {
    const r = actions().addImageNote({ x: 0, y: 0 }, { dataUrl: TINY_PNG_DATA_URL, mime: 'image/png', alt: 'x' });
    expect(r.ok).toBe(true);
    const note = state().document.notes[0]!;
    expect(note).toMatchObject({ kind: 'image', paperStyle: 'photo', caption: '', width: 260, height: 240 });
  });

  it('rejects mismatched or non-raster image data', () => {
    const bad1 = actions().addImageNote({ x: 0, y: 0 }, { dataUrl: TINY_PNG_DATA_URL, mime: 'image/jpeg', alt: '' });
    const bad2 = actions().addImageNote(
      { x: 0, y: 0 },
      { dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+', mime: 'image/png', alt: '' },
    );
    expect(bad1.ok).toBe(false);
    expect(bad2.ok).toBe(false);
    expect(state().document.notes).toHaveLength(0);
  });

  it('validates updates and does not mutate on invalid input', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const id = state().document.notes[0]!.id;
    const before = state().document;
    const pastLen = state().history.past.length;
    for (const patch of [
      { width: 10 },
      { height: 5000 },
      { x: Number.NaN },
      { rotationDeg: Number.POSITIVE_INFINITY },
      { paperColor: 'red' },
      { paperColor: '#12345' },
      { anchor: { u: 2, v: 0 } },
      { paperStyle: 'photo' as const },
      { caption: 'not for text' },
      { text: 'x'.repeat(LIMITS.maxTextLength + 1) },
      { fastener: { kind: 'tape' as never, color: '#000000' } },
    ]) {
      const r = actions().updateNote(id, patch);
      expect(r.ok, JSON.stringify(patch)).toBe(false);
    }
    expect(actions().updateNote(id, { bogus: 1 } as never).ok).toBe(false);
    expect(state().document).toBe(before);
    expect(state().history.past).toHaveLength(pastLen);
  });

  it('applies valid updates, normalizes rotation and clamps coordinates', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const id = state().document.notes[0]!.id;
    expect(actions().updateNote(id, { rotationDeg: 190, x: 5e9, width: 300, text: 'Hello\nworld' }).ok).toBe(true);
    const note = state().document.notes[0]!;
    expect(note.rotationDeg).toBe(-170);
    expect(note.x).toBe(LIMITS.coordinate);
    expect(note.width).toBe(300);
    expect(note.kind === 'text' && note.text).toBe('Hello\nworld');
  });

  it('treats no-op updates as no history entry', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const note = state().document.notes[0]!;
    const doc = state().document;
    expect(actions().updateNote(note.id, { x: note.x, anchor: { ...note.anchor }, fastener: { ...note.fastener } }).ok).toBe(true);
    expect(state().document).toBe(doc);
    expect(state().history.past).toHaveLength(1);
  });

  it('brings a note to front as an undoable command', () => {
    resetTestStore(makeTestBoard());
    expect(actions().bringToFront('a').ok).toBe(true);
    expect(state().document.notes.map((n) => n.id)).toEqual(['b', 'a']);
    const len = state().history.past.length;
    expect(actions().bringToFront('a').ok).toBe(true);
    expect(state().history.past).toHaveLength(len);
    actions().undo();
    expect(state().document.notes.map((n) => n.id)).toEqual(['a', 'b']);
  });
});

describe('T03 deletion, undo and redo', () => {
  it('cascades deletion of incident connections and undoes them together', () => {
    resetTestStore(makeTestBoard());
    const cam = { x: 12, y: 34, zoom: 2 };
    actions().setCamera(cam);
    actions().select({ kind: 'note', id: 'a' });
    expect(actions().removeSelected().ok).toBe(true);
    expect(state().document.notes.map((n) => n.id)).toEqual(['b']);
    expect(state().document.connections).toHaveLength(0);
    expect(state().ui.selection).toBeNull();
    actions().undo();
    expect(state().document.notes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(state().document.connections.map((c) => c.id)).toEqual(['ab']);
    expect(state().ui.camera).toEqual(cam);
    actions().redo();
    expect(state().document.notes.map((n) => n.id)).toEqual(['b']);
    expect(state().document.connections).toHaveLength(0);
    actions().undo();
    // A new commit clears redo.
    actions().updateNote('b', { text: 'changed' });
    expect(state().history.future).toHaveLength(0);
    actions().redo();
    expect(state().document.notes).toHaveLength(2);
  });

  it('removes a selected connection only', () => {
    resetTestStore(makeTestBoard());
    actions().select({ kind: 'connection', id: 'ab' });
    expect(actions().removeSelected().ok).toBe(true);
    expect(state().document.notes).toHaveLength(2);
    expect(state().document.connections).toHaveLength(0);
  });

  it('reports an error when nothing is selected', () => {
    expect(actions().removeSelected().ok).toBe(false);
  });

  it('undo invalidates stale selection, clears transient state, keeps tool and camera', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const id = state().document.notes[0]!.id;
    actions().setTool('connect');
    actions().chooseConnectEndpoint(id);
    actions().setCamera({ x: 5, y: 6, zoom: 1.5 });
    actions().undo();
    expect(state().document.notes).toHaveLength(0);
    expect(state().ui.selection).toBeNull();
    expect(state().ui.connectFromId).toBeNull();
    expect(state().ui.tool).toBe('connect');
    expect(state().ui.camera).toEqual({ x: 5, y: 6, zoom: 1.5 });
  });

  it('bounds history to 50 entries', () => {
    actions().addTextNote({ x: 0, y: 0 });
    const id = state().document.notes[0]!.id;
    for (let i = 1; i <= 70; i++) actions().updateNote(id, { x: i });
    expect(state().history.past).toHaveLength(LIMITS.maxHistory);
    for (let i = 0; i < 60; i++) actions().undo();
    expect(state().document.notes[0]!.x).toBe(20);
  });

  it('camera, tool, selection and pointer changes are not document edits', () => {
    resetTestStore(makeTestBoard());
    const doc = state().document;
    actions().setCamera({ x: 1, y: 2, zoom: 3 });
    actions().setTool('pan');
    actions().setTool('select');
    actions().select({ kind: 'note', id: 'a' });
    actions().setPointerWorld({ x: 3, y: 4 });
    actions().setEditingNote('a');
    expect(state().document).toBe(doc);
    expect(state().history.past).toHaveLength(0);
  });

  it('keeps camera reference when unchanged and clamps zoom', () => {
    const cam = state().ui.camera;
    actions().setCamera({ x: 0, y: 0, zoom: 1 });
    expect(state().ui.camera).toBe(cam);
    actions().setCamera({ x: 0, y: 0, zoom: 10 });
    expect(state().ui.camera.zoom).toBe(4);
  });
});

describe('drag preview', () => {
  it('does not touch the document until commit, then commits once', () => {
    resetTestStore(makeTestBoard());
    const doc = state().document;
    actions().setDragPreview({ noteId: 'a', x: 10, y: 10 });
    actions().setDragPreview({ noteId: 'a', x: 20, y: 30 });
    expect(state().document).toBe(doc);
    expect(actions().commitDrag().ok).toBe(true);
    expect(state().ui.dragPreview).toBeNull();
    expect(state().document.notes[0]).toMatchObject({ x: 20, y: 30 });
    expect(state().history.past).toHaveLength(1);
    actions().undo();
    expect(state().document.notes[0]).toMatchObject({ x: 0, y: 0 });
  });

  it('a no-op drag creates no history entry', () => {
    resetTestStore(makeTestBoard());
    actions().setDragPreview({ noteId: 'a', x: 0, y: 0 });
    actions().commitDrag();
    expect(state().history.past).toHaveLength(0);
  });

  it('cancelInteraction discards the preview', () => {
    resetTestStore(makeTestBoard());
    actions().setDragPreview({ noteId: 'a', x: 99, y: 99 });
    actions().cancelInteraction();
    expect(state().ui.dragPreview).toBeNull();
    expect(actions().commitDrag().ok).toBe(true);
    expect(state().document.notes[0]).toMatchObject({ x: 0, y: 0 });
  });
});

describe('resize preview (dragPreview with width/height)', () => {
  it('keeps the document unchanged until commit, then commits position and size as one entry', () => {
    resetTestStore(makeTestBoard());
    const doc = state().document;
    actions().setDragPreview({ noteId: 'a', x: -10, y: 5, width: 300, height: 200 });
    actions().setDragPreview({ noteId: 'a', x: -20, y: 5, width: 310, height: 210 });
    expect(state().document).toBe(doc);
    expect(state().ui.dragPreview).toEqual({ noteId: 'a', x: -20, y: 5, width: 310, height: 210 });
    expect(actions().commitDrag().ok).toBe(true);
    expect(state().ui.dragPreview).toBeNull();
    expect(state().document.notes[0]).toMatchObject({ x: -20, y: 5, width: 310, height: 210 });
    expect(state().history.past).toHaveLength(1);
    actions().undo();
    expect(state().document.notes[0]).toMatchObject({ x: 0, y: 0, width: 240, height: 160 });
    actions().redo();
    expect(state().document.notes[0]).toMatchObject({ width: 310, height: 210 });
  });

  it('clamps the size to the dimension limits and rejects a non-finite size', () => {
    resetTestStore(makeTestBoard());
    actions().setDragPreview({ noteId: 'a', x: 0, y: 0, width: 10, height: 99_999 });
    expect(state().ui.dragPreview).toEqual({
      noteId: 'a', x: 0, y: 0, width: LIMITS.minDimension, height: LIMITS.maxDimension,
    });
    const before = state().ui.dragPreview;
    actions().setDragPreview({ noteId: 'a', x: 0, y: 0, width: Number.NaN });
    expect(state().ui.dragPreview).toBe(before);
  });

  it('a resize back to the original geometry creates no history entry', () => {
    resetTestStore(makeTestBoard());
    actions().setDragPreview({ noteId: 'a', x: 0, y: 0, width: 240, height: 160 });
    expect(actions().commitDrag().ok).toBe(true);
    expect(state().history.past).toHaveLength(0);
    expect(state().ui.dragPreview).toBeNull();
  });

  it('cancelInteraction, setTool and undo clear the resize preview without committing', () => {
    resetTestStore(makeTestBoard());
    actions().updateNote('b', { x: 401 });
    const cancelers = [
      () => actions().cancelInteraction(),
      () => actions().setTool('pan'),
      () => actions().undo(),
    ];
    for (const cancel of cancelers) {
      actions().setDragPreview({ noteId: 'a', x: 0, y: 0, width: 500, height: 500 });
      cancel();
      expect(state().ui.dragPreview).toBeNull();
      expect(state().document.notes[0]).toMatchObject({ width: 240, height: 160 });
    }
    expect(state().history.past).toHaveLength(0);
  });
});

describe('T04 connections', () => {
  const twoNotes = (): BoardDocument => ({
    ...makeEmptyBoard(),
    notes: [makeTestTextNote({ id: 'a' }), makeTestTextNote({ id: 'b', x: 300 }), makeTestTextNote({ id: 'c', x: 600 })],
  });

  it('requires connect mode', () => {
    resetTestStore(twoNotes());
    expect(actions().chooseConnectEndpoint('a').ok).toBe(false);
  });

  it('records a source, then creates and selects a link, staying in connect mode', () => {
    resetTestStore(twoNotes());
    actions().setTool('connect');
    const first = actions().chooseConnectEndpoint('a');
    expect(first).toEqual({ ok: true, value: null });
    expect(state().ui.connectFromId).toBe('a');
    expect(state().document.connections).toHaveLength(0);
    const second = actions().chooseConnectEndpoint('b');
    expect(second.ok && typeof second.value === 'string').toBe(true);
    const conn = state().document.connections[0]!;
    expect(conn).toMatchObject({ from: 'a', to: 'b', color: '#B52C39', width: 1.5, slack: 0.25 });
    expect(state().ui.selection).toEqual({ kind: 'connection', id: conn.id });
    expect(state().ui.connectFromId).toBeNull();
    expect(state().ui.tool).toBe('connect');
  });

  it('rejects self-links and keeps the source', () => {
    resetTestStore(twoNotes());
    actions().setTool('connect');
    actions().chooseConnectEndpoint('a');
    const r = actions().chooseConnectEndpoint('a');
    expect(r.ok).toBe(false);
    expect(state().ui.connectFromId).toBe('a');
    expect(actions().chooseConnectEndpoint('c').ok).toBe(true);
  });

  it('rejects duplicate undirected pairs and keeps the source', () => {
    resetTestStore(twoNotes());
    actions().setTool('connect');
    actions().chooseConnectEndpoint('a');
    actions().chooseConnectEndpoint('b');
    actions().chooseConnectEndpoint('b');
    const dup = actions().chooseConnectEndpoint('a');
    expect(dup.ok).toBe(false);
    expect(state().ui.connectFromId).toBe('b');
    expect(state().document.connections).toHaveLength(1);
  });

  it('switching tools cancels an unfinished link', () => {
    resetTestStore(twoNotes());
    actions().setTool('connect');
    actions().chooseConnectEndpoint('a');
    actions().setPointerWorld({ x: 5, y: 5 });
    actions().setTool('select');
    expect(state().ui.connectFromId).toBeNull();
    expect(state().ui.pointerWorld).toBeNull();
  });

  it('validates connection updates', () => {
    resetTestStore(makeTestBoard());
    const doc = state().document;
    expect(actions().updateConnection('ab', { width: 0.1 }).ok).toBe(false);
    expect(actions().updateConnection('ab', { slack: 1.5 }).ok).toBe(false);
    expect(actions().updateConnection('ab', { color: 'blue' }).ok).toBe(false);
    expect(state().document).toBe(doc);
    expect(actions().updateConnection('ab', { width: 3, slack: 0, color: '#000000' }).ok).toBe(true);
    expect(state().document.connections[0]).toMatchObject({ width: 3, slack: 0, color: '#000000' });
  });
});

describe('appearance and board', () => {
  it('switches material without touching notes and keeps per-material tints', () => {
    resetTestStore(makeTestBoard());
    const notes = state().document.notes;
    expect(actions().setSurfaceColor('cork', '#996633').ok).toBe(true);
    expect(actions().updateAppearance({ material: 'magnetic' }).ok).toBe(true);
    expect(actions().setSurfaceColor('magnetic', '#DDDDDD').ok).toBe(true);
    expect(actions().updateAppearance({ material: 'cork' }).ok).toBe(true);
    const a = state().document.appearance;
    expect(a.surfaceColors).toEqual({ cork: '#996633', magnetic: '#DDDDDD' });
    expect(state().document.notes).toBe(notes);
    expect(actions().updateAppearance({ material: 'felt' as never }).ok).toBe(false);
  });

  it('renames boards within limits', () => {
    expect(actions().renameBoard('  Plans  ').ok).toBe(true);
    expect(state().document.name).toBe('Plans');
    expect(actions().renameBoard('   ').ok).toBe(false);
    expect(actions().renameBoard('x'.repeat(121)).ok).toBe(false);
  });

  it('replaceDocument resets history and transient UI', () => {
    actions().addTextNote({ x: 0, y: 0 });
    actions().setTool('connect');
    const demo = makeDemoBoard();
    actions().replaceDocument(demo, { x: 10, y: 20, zoom: 0.5 });
    expect(state().document).toBe(demo);
    expect(state().history).toEqual({ past: [], future: [] });
    expect(state().ui).toMatchObject({ tool: 'select', selection: null, camera: { x: 10, y: 20, zoom: 0.5 } });
  });

  it('demo board satisfies basic invariants', () => {
    const demo = makeDemoBoard();
    const ids = new Set(demo.notes.map((n) => n.id));
    expect(ids.size).toBe(demo.notes.length);
    expect(demo.connections.length).toBeGreaterThanOrEqual(3);
    expect(demo.notes.some((n) => n.kind === 'image')).toBe(true);
    for (const c of demo.connections) {
      expect(ids.has(c.from) && ids.has(c.to) && c.from !== c.to).toBe(true);
    }
  });
});
