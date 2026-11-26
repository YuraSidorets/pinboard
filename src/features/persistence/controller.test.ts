import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, createBoardStore, makeDemoBoard } from '@/core';
import type { BoardFile, BoardStore } from '@/core';
import { makeTestBoard } from '@/core/testing';
import { makeBoardFile } from './board-file';
import { DISABLED_MESSAGE, PersistenceController } from './controller';
import type { PersistenceOptions } from './controller';
import { readFileBytes } from './images';
import { MemoryStorage, namedError } from './test-helpers';

let store: BoardStore;
let storage: MemoryStorage;
let downloads: Array<{ blob: Blob; name: string }>;
const controllers: PersistenceController[] = [];

function makeController(options: Partial<PersistenceOptions> = {}): PersistenceController {
  const controller = new PersistenceController({
    storage,
    store,
    decodeImage: async () => {},
    download: (blob, name) => downloads.push({ blob, name }),
    ...options,
  });
  controllers.push(controller);
  return controller;
}

/** Start and wait for the initial load (retryLoad returns the in-flight load). */
async function startLoaded(controller: PersistenceController): Promise<void> {
  controller.start();
  await controller.retryLoad();
}

function jsonFile(value: unknown, name = 'board.json'): File {
  return new File([typeof value === 'string' ? value : JSON.stringify(value)], name, { type: 'application/json' });
}

function storedFile(): BoardFile {
  return storage.record as BoardFile;
}

function addNote(x = 0): void {
  const result = store.getState().actions.addTextNote({ x, y: 0 });
  expect(result.ok).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  store = createBoardStore();
  storage = new MemoryStorage();
  downloads = [];
});

afterEach(() => {
  for (const c of controllers.splice(0)) c.stop();
  vi.useRealTimers();
});

describe('hydration', () => {
  it('with no record keeps the empty board, hydrates and stores it once', async () => {
    const before = store.getState().document;
    const controller = makeController();
    expect(controller.getSnapshot()).toEqual({ hydrated: false, status: 'loading', message: null });
    await startLoaded(controller);
    expect(controller.getSnapshot().hydrated).toBe(true);
    expect(store.getState().document).toBe(before);
    await controller.flush();
    expect(controller.getSnapshot()).toEqual({ hydrated: true, status: 'saved', message: null });
    expect(storage.writes).toHaveLength(1);
    expect(storedFile().document).toEqual(before);
  });

  it('with a valid record replaces the document and camera, and resets history', async () => {
    const saved = makeBoardFile(makeDemoBoard(), { x: -120, y: 45, zoom: 1.75 });
    storage.record = structuredClone(saved);
    addNote(); // pre-existing history must be cleared
    const controller = makeController();
    await startLoaded(controller);
    const state = store.getState();
    expect(state.document).toEqual(saved.document);
    expect(state.ui.camera).toEqual(saved.camera);
    expect(state.history).toEqual({ past: [], future: [] });
    expect(controller.getSnapshot()).toEqual({ hydrated: true, status: 'saved', message: null });
    expect(storage.writes).toHaveLength(0);
  });

  it('with a corrupt record shows an error, stays unhydrated and never overwrites the record', async () => {
    const corrupt = { format: 'pinboard', version: 1, document: { schemaVersion: 1, notes: 'oops' }, camera: {} };
    storage.record = corrupt;
    const before = store.getState().document;
    const controller = makeController();
    await startLoaded(controller);
    const snap = controller.getSnapshot();
    expect(snap.hydrated).toBe(false);
    expect(snap.status).toBe('error');
    expect(snap.message).toMatch(/saved board is damaged/);
    expect(snap.message).toMatch(/has not been changed/);

    addNote();
    await vi.advanceTimersByTimeAsync(1000);
    await controller.flush();
    expect(storage.writes).toHaveLength(0);
    expect(storage.record).toBe(corrupt);
    expect(store.getState().document).not.toBe(before); // edit happened, but was not saved
  });

  it('with a future version fails safely', async () => {
    storage.record = { ...makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 }), version: 2 };
    const controller = makeController();
    await startLoaded(controller);
    expect(controller.getSnapshot().status).toBe('error');
    expect(controller.getSnapshot().message).toMatch(/format version 2/);
  });

  it('retryLoad recovers after a read failure', async () => {
    storage.readError = namedError('UnknownError');
    const controller = makeController();
    await startLoaded(controller);
    expect(controller.getSnapshot()).toMatchObject({ hydrated: false, status: 'error' });
    expect(controller.getSnapshot().message).toMatch(/could not be read/);

    storage.readError = null;
    storage.record = makeBoardFile(makeTestBoard(), { x: 1, y: 2, zoom: 1 });
    await controller.retryLoad();
    expect(controller.getSnapshot()).toEqual({ hydrated: true, status: 'saved', message: null });
    expect(store.getState().document.name).toBe('Test board');
  });

  it('continueWithoutStorage enables an ephemeral session that never writes', async () => {
    const corrupt = { format: 'pinboard', version: 1 };
    storage.record = corrupt;
    const controller = makeController();
    await startLoaded(controller);
    controller.continueWithoutStorage();
    expect(controller.getSnapshot()).toEqual({ hydrated: true, status: 'disabled', message: DISABLED_MESSAGE });

    addNote();
    store.getState().actions.setCamera({ x: 10, y: 10, zoom: 2 });
    await vi.advanceTimersByTimeAsync(2000);
    window.dispatchEvent(new Event('pagehide'));
    await controller.flush();
    expect(storage.writes).toHaveLength(0);
    expect(storage.record).toBe(corrupt);
    expect(controller.getSnapshot().status).toBe('disabled');
    // retryLoad does nothing once disabled.
    await controller.retryLoad();
    expect(storage.readCount).toBe(1);
  });

  it('continueWithoutStorage during loading ignores the late load result', async () => {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    storage.holdReads();
    const before = store.getState().document;
    const controller = makeController();
    controller.start();
    controller.continueWithoutStorage();
    storage.releaseRead();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().document).toBe(before);
    expect(controller.getSnapshot().status).toBe('disabled');
  });

  it('Strict Mode remount loads once and applies the result once', async () => {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    storage.holdReads();
    const replace = vi.spyOn(store.getState().actions, 'replaceDocument');
    const controller = makeController();
    controller.start();
    controller.stop();
    controller.start();
    storage.releaseRead();
    await controller.retryLoad();
    expect(storage.readCount).toBe(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().hydrated).toBe(true);
  });

  it('a load finishing after a real unmount is not applied; remounting loads again', async () => {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    storage.holdReads();
    const before = store.getState().document;
    const controller = makeController();
    controller.start();
    controller.stop();
    storage.releaseRead();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getState().document).toBe(before);
    expect(controller.getSnapshot().hydrated).toBe(false);
    await startLoaded(controller);
    expect(storage.readCount).toBe(2);
    expect(store.getState().document.name).toBe('Test board');
  });
});

describe('autosave', () => {
  async function ready(): Promise<PersistenceController> {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    const controller = makeController();
    await startLoaded(controller);
    return controller;
  }

  it('debounces by 400 ms of idle time and saves the newest document', async () => {
    const controller = await ready();
    addNote(0);
    expect(controller.getSnapshot().status).toBe('pending');
    await vi.advanceTimersByTimeAsync(300);
    addNote(100);
    await vi.advanceTimersByTimeAsync(399);
    expect(storage.writes).toHaveLength(0);
    expect(controller.getSnapshot().status).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await controller.flush();
    expect(storage.writes).toHaveLength(1);
    expect(storedFile().document).toBe(store.getState().document);
    expect(storedFile().document.notes).toHaveLength(4);
    expect(controller.getSnapshot()).toEqual({ hydrated: true, status: 'saved', message: null });
  });

  it('saves camera changes and ignores transient UI changes', async () => {
    const controller = await ready();
    const actions = store.getState().actions;
    actions.select({ kind: 'note', id: 'a' });
    actions.setTool('connect');
    actions.setPointerWorld({ x: 3, y: 4 });
    actions.setDragPreview({ noteId: 'a', x: 50, y: 50 });
    actions.setEditingNote('a');
    await vi.advanceTimersByTimeAsync(1000);
    expect(storage.writes).toHaveLength(0);
    expect(controller.getSnapshot().status).toBe('saved');

    actions.setCamera({ x: 33, y: -7, zoom: 2.5 });
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    expect(storage.writes).toHaveLength(1);
    const saved = storedFile();
    expect(saved.camera).toEqual({ x: 33, y: -7, zoom: 2.5 });
    // Only the portable shape is stored: no preview, selection, history or editor state.
    expect(Object.keys(saved).sort()).toEqual(['camera', 'document', 'format', 'version']);
    expect(Object.keys(saved.camera).sort()).toEqual(['x', 'y', 'zoom']);
    expect(saved.document.notes.find((n) => n.id === 'a')).toMatchObject({ x: 0, y: 0 });
  });

  it('writes strictly one at a time and coalesces changes made during a write', async () => {
    const controller = await ready();
    storage.manualWrites = true;
    addNote(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(storage.pendingWrites).toHaveLength(1);
    expect(controller.getSnapshot().status).toBe('saving');

    addNote(100);
    await vi.advanceTimersByTimeAsync(400);
    addNote(200);
    await vi.advanceTimersByTimeAsync(400);
    expect(storage.pendingWrites).toHaveLength(1); // second write waits for the first

    storage.pendingWrites[0]!.resolve();
    await vi.advanceTimersByTimeAsync(0);
    // The first write finished, but newer changes are not durable yet.
    expect(controller.getSnapshot().status).not.toBe('saved');
    expect(storage.pendingWrites).toHaveLength(2);
    storage.pendingWrites[1]!.resolve();
    await controller.flush();

    expect(storage.writes).toHaveLength(2);
    expect(storage.maxConcurrentWrites).toBe(1);
    expect(storage.writes[0]!.document.notes).toHaveLength(3);
    expect(storage.writes[1]!.document.notes).toHaveLength(5);
    expect(storage.writes[1]!.document).toBe(store.getState().document);
    expect(controller.getSnapshot().status).toBe('saved');
  });

  it('never reports saved while a newer change is still waiting for its debounce', async () => {
    const controller = await ready();
    storage.manualWrites = true;
    addNote(0);
    await vi.advanceTimersByTimeAsync(400);
    addNote(100); // newer change, timer running
    storage.pendingWrites[0]!.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().status).toBe('pending');
    await vi.advanceTimersByTimeAsync(400);
    storage.pendingWrites[1]!.resolve();
    await controller.flush();
    expect(controller.getSnapshot().status).toBe('saved');
  });

  it('keeps a quota failure visible, keeps export working, and recovers on a later save', async () => {
    const controller = await ready();
    storage.writeError = namedError('QuotaExceededError');
    addNote(0);
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    let snap = controller.getSnapshot();
    expect(snap.hydrated).toBe(true);
    expect(snap.status).toBe('error');
    expect(snap.message).toMatch(/storage is full/);

    // Another edit keeps the error visible while it retries; no false "saved".
    addNote(50);
    expect(controller.getSnapshot().status).toBe('error');
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    expect(controller.getSnapshot().status).toBe('error');

    const exported = await controller.exportBoard();
    expect(exported.ok).toBe(true);
    expect(downloads).toHaveLength(1);

    storage.writeError = null;
    addNote(100);
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    snap = controller.getSnapshot();
    expect(snap).toEqual({ hydrated: true, status: 'saved', message: null });
    expect(storedFile().document).toBe(store.getState().document);
  });

  it('flushes a pending save on pagehide and when the page becomes hidden', async () => {
    const controller = await ready();
    addNote(0);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0); // microtasks only; the 400 ms timer has not fired
    expect(storage.writes).toHaveLength(1);

    addNote(100);
    document.dispatchEvent(new Event('visibilitychange')); // still visible: no flush
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.writes).toHaveLength(1);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.writes).toHaveLength(2);
    expect(storedFile().document).toBe(store.getState().document);
    expect(controller.getSnapshot().status).toBe('saved');
  });

  it('refuses to store a document that could not be loaded again', async () => {
    const controller = await ready();
    const doc = store.getState().document;
    store.setState({ document: { ...doc, appearance: { ...doc.appearance, defaultPaperColor: 'red;}' } } });
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    expect(storage.writes).toHaveLength(0);
    expect(controller.getSnapshot().status).toBe('error');
    expect(controller.getSnapshot().message).toMatch(/invalid data/);
  });

  it('a stale queued snapshot never overwrites an imported document', async () => {
    const controller = await ready();
    storage.manualWrites = true;
    addNote(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(storage.pendingWrites).toHaveLength(1); // old document is being written

    const imported = makeBoardFile({ ...makeDemoBoard(), name: 'Imported' }, { x: 9, y: 9, zoom: 1 });
    const result = await controller.importBoard(jsonFile(imported));
    expect(result.ok).toBe(true);
    storage.pendingWrites[0]!.resolve();
    await vi.advanceTimersByTimeAsync(400);
    storage.pendingWrites[1]!.resolve();
    await controller.flush();

    expect(storage.writes).toHaveLength(2);
    expect(storedFile().document.name).toBe('Imported');
    expect(storedFile().camera).toEqual({ x: 9, y: 9, zoom: 1 });
    expect(controller.getSnapshot().status).toBe('saved');
  });
});

describe('import and export', () => {
  async function ready(): Promise<PersistenceController> {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    const controller = makeController();
    await startLoaded(controller);
    addNote(0); // create history to prove failed imports keep it
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    return controller;
  }

  it('rejects bad files with a useful error and leaves the board, history and record untouched', async () => {
    const controller = await ready();
    const good = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    const withConnections = (patch: Record<string, unknown>) =>
      JSON.parse(JSON.stringify({ ...good, document: { ...good.document, ...patch } })) as unknown;
    const conn = good.document.connections[0]!;
    const cases: Array<[File, RegExp]> = [
      [jsonFile('{ not json'), /not valid JSON/],
      [jsonFile({ ...good, version: 3 }), /format version 3/],
      [jsonFile(withConnections({ connections: [{ ...conn, to: 'ghost' }] })), /does not exist/],
      [jsonFile(withConnections({ connections: [conn, { ...conn, id: 'x', from: conn.to, to: conn.from }] })), /same two notes/],
      [jsonFile(withConnections({ appearance: { ...good.document.appearance, material: 'wood' } })), /material/],
      [jsonFile(withConnections({ notes: [{ ...good.document.notes[0]!, paperColor: 'javascript:1' }, good.document.notes[1]] })), /paperColor/],
      [new File([new Uint8Array([0xff, 0xfe, 0x00])], 'bin.json'), /UTF-8/],
    ];
    const state = store.getState();
    const record = storage.record;
    const writes = storage.writes.length;
    for (const [file, pattern] of cases) {
      const result = await controller.importBoard(file);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(pattern);
    }
    await vi.advanceTimersByTimeAsync(1000);
    await controller.flush();
    expect(store.getState().document).toBe(state.document);
    expect(store.getState().history).toBe(state.history);
    expect(store.getState().history.past.length).toBeGreaterThan(0);
    expect(storage.record).toBe(record);
    expect(storage.writes).toHaveLength(writes);
  });

  it('rejects files over 32 MiB before reading them', async () => {
    const controller = await ready();
    const file = jsonFile('{}');
    Object.defineProperty(file, 'size', { value: LIMITS.maxImportBytes + 1 });
    const read = vi.spyOn(file, 'arrayBuffer');
    const result = await controller.importBoard(file);
    expect(result).toEqual({ ok: false, error: 'The file is larger than 32 MiB, so it cannot be imported.' });
    expect(read).not.toHaveBeenCalled();
  });

  it('exports a sanitized UTF-8 JSON file that imports back to the same document and camera', async () => {
    const controller = await ready();
    const demo = makeDemoBoard();
    store.getState().actions.replaceDocument({ ...demo, name: 'Trip: "Alps" / 2026' }, { x: 15, y: -30, zoom: 0.5 });
    const original = store.getState().document;

    const result = await controller.exportBoard();
    expect(result.ok).toBe(true);
    expect(downloads).toHaveLength(1);
    const { blob, name } = downloads[0]!;
    expect(name).toBe('Trip-Alps-2026.pinboard.json');
    expect(blob.type).toBe('application/json;charset=utf-8');
    const text = new TextDecoder().decode(await readFileBytes(blob));
    const parsed = JSON.parse(text) as BoardFile;
    expect(parsed).toEqual({ format: 'pinboard', version: 1, document: original, camera: { x: 15, y: -30, zoom: 0.5 } });

    // Replace with an empty board, then import the exported file.
    store.getState().actions.replaceDocument(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    addNote();
    const imported = await controller.importBoard(new File([blob], name, { type: 'application/json' }));
    expect(imported.ok).toBe(true);
    const state = store.getState();
    expect(state.document).toEqual(original);
    expect(state.ui.camera).toEqual({ x: 15, y: -30, zoom: 0.5 });
    expect(state.history).toEqual({ past: [], future: [] });
    expect(state.ui.selection).toBeNull();

    // The import schedules a save of the imported board.
    expect(controller.getSnapshot().status).toBe('pending');
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    expect(storedFile().document).toEqual(original);
    expect(controller.getSnapshot().status).toBe('saved');
  });

  it('accepts a UTF-8 byte order mark', async () => {
    const controller = await ready();
    const file = new File(['﻿', JSON.stringify(makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 }))], 'b.json');
    expect((await controller.importBoard(file)).ok).toBe(true);
  });

  it('import works in disabled mode without saving', async () => {
    storage.record = { broken: true };
    const controller = makeController();
    await startLoaded(controller);
    controller.continueWithoutStorage();
    const result = await controller.importBoard(jsonFile(makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 })));
    expect(result.ok).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(storage.writes).toHaveLength(0);
    expect(storage.record).toEqual({ broken: true });
  });

  it('refuses import before hydration', async () => {
    storage.record = { broken: true };
    const controller = makeController();
    await startLoaded(controller);
    const result = await controller.importBoard(jsonFile(makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 })));
    expect(result.ok).toBe(false);
  });
});

describe('prepareImage', () => {
  it('returns an asset that the store accepts and that saves without re-validation errors', async () => {
    storage.record = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    const controller = makeController();
    await startLoaded(controller);
    const png = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
      (c) => c.charCodeAt(0),
    );
    const prepared = await controller.prepareImage(new File([png], 'beach_day.png', { type: 'image/png' }));
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.value.alt).toBe('beach day');
    expect(store.getState().actions.addImageNote({ x: 0, y: 0 }, prepared.value).ok).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    await controller.flush();
    expect(controller.getSnapshot().status).toBe('saved');
    expect(storedFile().document.notes.at(-1)).toMatchObject({ kind: 'image', image: prepared.value });
  });

  it('reports decode failures', async () => {
    const controller = makeController({
      decodeImage: async () => {
        throw new Error('bad');
      },
    });
    await startLoaded(controller);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const result = await controller.prepareImage(new File([png], 'x.png', { type: 'image/png' }));
    expect(result.ok).toBe(false);
  });
});
