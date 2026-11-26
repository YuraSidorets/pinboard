/**
 * Small storage adapter for the single board snapshot. The controller only sees
 * this interface, so tests can inject open, read, write and quota failures.
 */
import type { BoardFile } from '@/core';

export const DB_NAME = 'pinboard-local';
export const DB_VERSION = 1;
export const STORE_NAME = 'snapshots';
export const SNAPSHOT_KEY = 'current';

export interface SnapshotStorage {
  /** The stored value as an untrusted structured clone, or undefined when there is no record. */
  read(): Promise<unknown>;
  /** Resolves only after the write transaction has completed. */
  write(file: BoardFile): Promise<void>;
  /** Close any open connection. */
  close(): void;
}

/** Error with a message that is safe and useful to show the user. */
export class StorageError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = 'StorageError';
  }
}

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return '';
}

/** Turn a DOMException or other storage failure into a user-facing message. */
export function describeStorageError(error: unknown, action: 'open' | 'read' | 'write'): string {
  if (error instanceof StorageError) return error.message;
  const name = errorName(error);
  if (name === 'QuotaExceededError') {
    return 'Browser storage is full, so recent changes are not saved. Export the board to keep a copy.';
  }
  if (name === 'InvalidStateError' || name === 'SecurityError') {
    return 'Browser storage is not available (it may be blocked in private browsing or by site settings).';
  }
  if (name === 'VersionError') {
    return 'The saved board was written by a newer version of Pinboard.';
  }
  if (action === 'write') return 'The board could not be saved to browser storage.';
  if (action === 'read') return 'The saved board could not be read from browser storage.';
  return 'Browser storage could not be opened.';
}

function requestError(request: IDBRequest | IDBTransaction, fallback: string): unknown {
  return request.error ?? new Error(fallback);
}

/** IndexedDB adapter: database `pinboard-local` v1, store `snapshots`, key `current`. */
export function createIndexedDbStorage(factory?: IDBFactory): SnapshotStorage {
  let connection: Promise<IDBDatabase> | null = null;

  const open = (): Promise<IDBDatabase> => {
    if (connection) return connection;
    const idb = factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      if (!idb) {
        reject(new StorageError('This browser does not provide IndexedDB storage.'));
        return;
      }
      let request: IDBOpenDBRequest;
      try {
        request = idb.open(DB_NAME, DB_VERSION);
      } catch (error) {
        reject(new StorageError(describeStorageError(error, 'open'), error));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      request.onblocked = () => {
        reject(new StorageError('Browser storage is in use by another Pinboard tab. Close other tabs and retry.'));
      };
      request.onerror = () => {
        reject(new StorageError(describeStorageError(request.error, 'open'), request.error));
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        db.onclose = () => {
          connection = null;
        };
        resolve(db);
      };
    });
    connection = attempt;
    // A failed open is not cached, so a retry opens again.
    attempt.catch(() => {
      if (connection === attempt) connection = null;
    });
    return attempt;
  };

  return {
    async read() {
      const db = await open();
      return new Promise<unknown>((resolve, reject) => {
        let value: unknown;
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const request = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
          request.onsuccess = () => {
            value = request.result;
          };
          tx.oncomplete = () => resolve(value);
          tx.onerror = () => reject(new StorageError(describeStorageError(tx.error, 'read'), tx.error));
          tx.onabort = () =>
            reject(new StorageError(describeStorageError(requestError(tx, 'aborted'), 'read'), tx.error));
        } catch (error) {
          reject(new StorageError(describeStorageError(error, 'read'), error));
        }
      });
    },

    async write(file) {
      const db = await open();
      return new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite', { durability: 'strict' });
          tx.objectStore(STORE_NAME).put(file, SNAPSHOT_KEY);
          tx.oncomplete = () => resolve();
          // An error event is followed by abort; reject once with the first known cause.
          tx.onerror = () => {
            reject(new StorageError(describeStorageError(tx.error, 'write'), tx.error));
          };
          tx.onabort = () =>
            reject(new StorageError(describeStorageError(requestError(tx, 'aborted'), 'write'), tx.error));
        } catch (error) {
          reject(new StorageError(describeStorageError(error, 'write'), error));
        }
      });
    },

    close() {
      const pending = connection;
      connection = null;
      // A connection that failed to open has nothing to close; its error was already reported.
      pending?.then((db) => db.close()).catch(() => undefined);
    },
  };
}
