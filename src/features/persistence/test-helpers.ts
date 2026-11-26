/**
 * Test-only helpers for the persistence feature. Not imported by production code.
 */
import type { BoardFile } from '@/core';
import type { SnapshotStorage } from './snapshot-storage';

export interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * In-memory storage. In manual mode each write waits until the test settles it,
 * so ordering and coalescing can be checked step by step.
 */
export class MemoryStorage implements SnapshotStorage {
  record: unknown;
  readonly writes: BoardFile[] = [];
  readonly pendingWrites: Deferred<void>[] = [];
  manualWrites = false;
  readError: unknown = null;
  writeError: unknown = null;
  readCount = 0;
  activeWrites = 0;
  maxConcurrentWrites = 0;
  private readGate: Deferred<void> | null = null;

  constructor(record?: unknown) {
    this.record = record;
  }

  /** Hold the next reads until `releaseRead` is called. */
  holdReads(): void {
    this.readGate = deferred<void>();
  }

  releaseRead(): void {
    this.readGate?.resolve();
    this.readGate = null;
  }

  async read(): Promise<unknown> {
    this.readCount += 1;
    if (this.readGate) await this.readGate.promise;
    if (this.readError) throw this.readError;
    return this.record;
  }

  async write(file: BoardFile): Promise<void> {
    this.activeWrites += 1;
    this.maxConcurrentWrites = Math.max(this.maxConcurrentWrites, this.activeWrites);
    try {
      if (this.manualWrites) {
        const gate = deferred<void>();
        this.pendingWrites.push(gate);
        await gate.promise;
      }
      if (this.writeError) throw this.writeError;
      this.writes.push(file);
      this.record = file;
    } finally {
      this.activeWrites -= 1;
    }
  }

  close(): void {}
}

/** Build a DOMException-like error with a given name. */
export function namedError(name: string, message = name): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** Bytes of a minimal JPEG / WebP header (enough for signature checks). */
export const JPEG_HEAD = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
export const WEBP_HEAD = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
]);

/** A canonical PNG-signed data URL that decodes to at least `minBytes` (+9) bytes. */
export function fakePngDataUrl(minBytes: number): string {
  return `data:image/png;base64,iVBORw0KGgoA${'A'.repeat(4 * Math.ceil(minBytes / 3))}`;
}

export function bytesToDataUrl(mime: string, bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `data:${mime};base64,${btoa(binary)}`;
}
