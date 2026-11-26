import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { makeTestBoard } from '@/core/testing';
import { makeBoardFile } from './board-file';
import {
  DB_NAME,
  DB_VERSION,
  SNAPSHOT_KEY,
  STORE_NAME,
  StorageError,
  createIndexedDbStorage,
  describeStorageError,
} from './snapshot-storage';
import { namedError } from './test-helpers';

function openRaw(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getRaw(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(SNAPSHOT_KEY);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

describe('createIndexedDbStorage', () => {
  it('reads undefined when there is no record', async () => {
    const storage = createIndexedDbStorage(new IDBFactory());
    await expect(storage.read()).resolves.toBeUndefined();
    storage.close();
  });

  it('writes to pinboard-local v1, store "snapshots", key "current", and reads it back', async () => {
    const factory = new IDBFactory();
    const storage = createIndexedDbStorage(factory);
    const file = makeBoardFile(makeTestBoard(), { x: 5, y: 6, zoom: 2 });
    await storage.write(file);
    await expect(storage.read()).resolves.toEqual(file);
    storage.close();

    // An independent connection sees the committed record once write() resolved.
    const db = await openRaw(factory);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames]).toEqual([STORE_NAME]);
    const stored = await getRaw(db);
    expect(stored).toEqual(file);
    expect(stored).not.toBe(file);
    db.close();
  });

  it('replaces the single record on each write', async () => {
    const factory = new IDBFactory();
    const storage = createIndexedDbStorage(factory);
    const first = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    const second = makeBoardFile({ ...makeTestBoard(), name: 'Second' }, { x: 1, y: 1, zoom: 1 });
    await storage.write(first);
    await storage.write(second);
    const read = (await storage.read()) as typeof second;
    expect(read.document.name).toBe('Second');
    storage.close();
  });

  it('reports open failures with a useful message and opens again on retry', async () => {
    const factory = new IDBFactory();
    let fail = true;
    const flaky = {
      open: (name: string, version?: number) => {
        if (fail) throw namedError('SecurityError');
        return factory.open(name, version);
      },
    } as unknown as IDBFactory;
    const storage = createIndexedDbStorage(flaky);
    await expect(storage.read()).rejects.toThrow(/Browser storage is not available/);
    fail = false;
    await expect(storage.read()).resolves.toBeUndefined();
    storage.close();
  });

  it('reports a missing IndexedDB', async () => {
    const storage = createIndexedDbStorage(undefined as unknown as IDBFactory);
    const original = globalThis.indexedDB;
    try {
      // @ts-expect-error simulate a browser without IndexedDB
      delete globalThis.indexedDB;
      await expect(storage.read()).rejects.toBeInstanceOf(StorageError);
    } finally {
      globalThis.indexedDB = original;
    }
  });

  it('rejects a write whose transaction aborts and keeps the previous record', async () => {
    const factory = new IDBFactory();
    const storage = createIndexedDbStorage(factory);
    const first = makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    await storage.write(first);
    // A function cannot be structured-cloned, so put() throws DataCloneError.
    const bad = { ...first, camera: { x: 0, y: 0, zoom: 1, fn: () => 1 } } as unknown as typeof first;
    await expect(storage.write(bad)).rejects.toBeInstanceOf(StorageError);
    await expect(storage.read()).resolves.toEqual(first);
    storage.close();
  });
});

describe('describeStorageError', () => {
  it('maps quota and access errors to clear messages', () => {
    expect(describeStorageError(namedError('QuotaExceededError'), 'write')).toMatch(/storage is full/);
    expect(describeStorageError(namedError('InvalidStateError'), 'open')).toMatch(/not available/);
    expect(describeStorageError(new Error('x'), 'write')).toBe('The board could not be saved to browser storage.');
    expect(describeStorageError(new Error('x'), 'read')).toMatch(/could not be read/);
  });
});
