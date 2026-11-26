/**
 * Persistence controller: hydration, autosave, JSON import/export and photo preparation.
 * Framework-free so tests can drive it directly; `usePersistence` adapts it to React.
 */
import { LIMITS, useBoardStore } from '@/core';
import type {
  BoardDocument,
  BoardState,
  BoardStore,
  Camera,
  ImageAsset,
  Result,
  SaveStatus,
} from '@/core';
import { boardFileName, makeBoardFile, parseBoardFile } from './board-file';
import { defaultImageDecoder, formatMiB, prepareImageFile, readFileBytes } from './images';
import type { ImageDecoder } from './images';
import { createIndexedDbStorage, describeStorageError } from './snapshot-storage';
import type { SnapshotStorage } from './snapshot-storage';

export const AUTOSAVE_DELAY_MS = 400;
/** Delay before the export object URL is revoked, so the browser can start the download. */
export const REVOKE_DELAY_MS = 10_000;

export const DISABLED_MESSAGE =
  'Changes are not saved in this session. Export the board to keep a copy.';

export interface PersistenceState {
  hydrated: boolean;
  status: SaveStatus;
  message: string | null;
}

export interface PersistenceOptions {
  /** Snapshot storage. Defaults to IndexedDB `pinboard-local`. */
  storage?: SnapshotStorage;
  /** Board store. Defaults to the app store. */
  store?: BoardStore;
  /** Idle delay before an autosave. Defaults to 400 ms. */
  debounceMs?: number;
  /** Proves a prepared photo decodes. Defaults to createImageBitmap / HTMLImageElement.decode. */
  decodeImage?: ImageDecoder;
  /** Starts a file download. Defaults to a temporary object URL and an anchor click. */
  download?: (blob: Blob, fileName: string) => void;
}

type Phase = 'idle' | 'loading' | 'error' | 'ready' | 'disabled';

/** Default download: temporary object URL, revoked after the browser has taken the file. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}

export class PersistenceController {
  private state: PersistenceState = { hydrated: false, status: 'loading', message: null };
  private readonly listeners = new Set<() => void>();
  private readonly storage: SnapshotStorage;
  private readonly store: BoardStore;
  private readonly debounceMs: number;
  private readonly decodeImage: ImageDecoder;
  private readonly download: (blob: Blob, fileName: string) => void;
  /** Image assets already validated, by identity, so saves do not re-check image bytes. */
  private readonly validatedImages = new WeakSet<ImageAsset>();

  private phase: Phase = 'idle';
  private active = false;
  private loadGeneration = 0;
  private loadPromise: Promise<void> | null = null;

  private unsubscribeStore: (() => void) | null = null;
  private lastDocument: BoardDocument | null = null;
  private lastCamera: Camera | null = null;

  /** Increments for each observed document/camera change. */
  private requestedSeq = 0;
  /** The newest sequence number known to be durable in storage. */
  private durableSeq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writePromise: Promise<void> | null = null;
  private writeQueued = false;
  private writeFailed = false;

  constructor(options: PersistenceOptions = {}) {
    this.storage = options.storage ?? createIndexedDbStorage();
    this.store = options.store ?? useBoardStore;
    this.debounceMs = options.debounceMs ?? AUTOSAVE_DELAY_MS;
    this.decodeImage = options.decodeImage ?? defaultImageDecoder;
    this.download = options.download ?? downloadBlob;
  }

  // ---------------------------------------------------------------------------
  // External store protocol (useSyncExternalStore)
  // ---------------------------------------------------------------------------

  readonly getSnapshot = (): PersistenceState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(patch: Partial<PersistenceState>): void {
    const next = { ...this.state, ...patch };
    if (
      next.hydrated === this.state.hydrated &&
      next.status === this.state.status &&
      next.message === this.state.message
    ) {
      return;
    }
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /** Mount: load once, then observe the store. Safe to call again after stop (Strict Mode). */
  start(): void {
    if (this.active) return;
    this.active = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', this.handlePageHide);
      document.addEventListener('visibilitychange', this.handleVisibility);
    }
    if (this.phase === 'idle') {
      void this.load();
    } else if (this.phase === 'ready') {
      this.attachStore();
      this.checkForChanges(this.store.getState());
    }
  }

  /** Unmount: stop observing, flush a pending save. An in-flight load is applied only if remounted. */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', this.handlePageHide);
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
    this.detachStore();
    if (this.timer !== null) void this.flush();
  }

  private readonly handlePageHide = (): void => {
    void this.flush();
  };

  private readonly handleVisibility = (): void => {
    if (document.visibilityState === 'hidden') void this.flush();
  };

  // ---------------------------------------------------------------------------
  // Hydration
  // ---------------------------------------------------------------------------

  private load(): Promise<void> {
    const generation = ++this.loadGeneration;
    this.phase = 'loading';
    this.setState({ hydrated: false, status: 'loading', message: null });
    const promise = this.runLoad(generation).finally(() => {
      if (this.loadPromise === promise) this.loadPromise = null;
    });
    this.loadPromise = promise;
    return promise;
  }

  private async runLoad(generation: number): Promise<void> {
    let raw: unknown;
    try {
      raw = await this.storage.read();
    } catch (error) {
      if (!this.isCurrentLoad(generation)) return;
      this.failLoad(`${describeStorageError(error, 'read')} The saved board has not been changed.`);
      return;
    }
    if (!this.isCurrentLoad(generation)) return;

    if (raw === undefined) {
      // First run: keep the trusted empty board and store it once to confirm storage works.
      this.becomeReady(true);
      return;
    }
    const parsed = parseBoardFile(raw, { validatedImages: this.validatedImages });
    if (!parsed.ok) {
      this.failLoad(
        `The saved board is damaged and could not be opened: ${parsed.error} It has not been changed or deleted.`,
      );
      return;
    }
    this.store.getState().actions.replaceDocument(parsed.value.document, parsed.value.camera);
    this.becomeReady(false);
  }

  /** False when the load was superseded, or the controller was unmounted (it reloads on remount). */
  private isCurrentLoad(generation: number): boolean {
    if (generation !== this.loadGeneration) return false;
    if (!this.active) {
      this.phase = 'idle';
      return false;
    }
    return true;
  }

  private failLoad(message: string): void {
    this.phase = 'error';
    this.setState({ hydrated: false, status: 'error', message });
  }

  private becomeReady(writeInitial: boolean): void {
    this.phase = 'ready';
    const state = this.store.getState();
    this.lastDocument = state.document;
    this.lastCamera = state.ui.camera;
    this.attachStore();
    if (writeInitial) {
      this.requestedSeq += 1;
      this.setState({ hydrated: true, status: 'saving', message: null });
      this.enqueueWrite();
    } else {
      this.durableSeq = this.requestedSeq;
      this.setState({ hydrated: true, status: 'saved', message: null });
    }
  }

  readonly retryLoad = async (): Promise<void> => {
    if (this.phase === 'loading' && this.loadPromise) return this.loadPromise;
    if (this.phase !== 'error') return;
    return this.load();
  };

  readonly continueWithoutStorage = (): void => {
    if (this.phase === 'ready' || this.phase === 'disabled') return;
    // Supersede any in-flight load. The stored record is never touched in this session.
    this.loadGeneration += 1;
    this.phase = 'disabled';
    this.setState({ hydrated: true, status: 'disabled', message: DISABLED_MESSAGE });
  };

  // ---------------------------------------------------------------------------
  // Autosave
  // ---------------------------------------------------------------------------

  private attachStore(): void {
    if (this.unsubscribeStore) return;
    this.unsubscribeStore = this.store.subscribe((state) => this.checkForChanges(state));
  }

  private detachStore(): void {
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
  }

  /** Only the document and camera references matter; previews, selection and history do not. */
  private checkForChanges(state: BoardState): void {
    if (this.phase !== 'ready') return;
    if (state.document === this.lastDocument && state.ui.camera === this.lastCamera) return;
    this.lastDocument = state.document;
    this.lastCamera = state.ui.camera;
    this.requestedSeq += 1;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(this.handleTimer, this.debounceMs);
    if (this.state.status !== 'error') this.setState({ status: 'pending', message: null });
  }

  private readonly handleTimer = (): void => {
    this.timer = null;
    this.enqueueWrite();
  };

  /** Write any unsaved change now. Resolves when the write queue is idle. */
  flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
      this.enqueueWrite();
    }
    return this.writePromise ?? Promise.resolve();
  }

  private enqueueWrite(): void {
    if (this.phase !== 'ready') return;
    if (this.writePromise) {
      // Coalesce: the running loop writes the newest snapshot after the current write.
      this.writeQueued = true;
      return;
    }
    const promise = this.runWrites().finally(() => {
      this.writePromise = null;
      this.settleStatus();
    });
    this.writePromise = promise;
  }

  private async runWrites(): Promise<void> {
    do {
      this.writeQueued = false;
      if (this.durableSeq === this.requestedSeq || !this.lastDocument || !this.lastCamera) break;
      const seq = this.requestedSeq;
      const file = makeBoardFile(this.lastDocument, this.lastCamera);
      if (this.state.status !== 'error') this.setState({ status: 'saving', message: null });

      // Never store a record that could not be loaded again.
      const check = parseBoardFile(file, { validatedImages: this.validatedImages });
      if (!check.ok) {
        this.writeFailed = true;
        this.setState({
          status: 'error',
          message: `The board could not be saved because it contains invalid data: ${check.error}`,
        });
        continue;
      }
      try {
        await this.storage.write(file);
        // Sequence numbers only grow, so an older write can never mark a newer change saved.
        this.durableSeq = Math.max(this.durableSeq, seq);
        this.writeFailed = false;
      } catch (error) {
        this.writeFailed = true;
        this.setState({
          status: 'error',
          message: `${describeStorageError(error, 'write')} Changes stay open in this tab; saving is retried after the next change.`,
        });
      }
    } while (this.writeQueued && this.phase === 'ready');
  }

  private settleStatus(): void {
    if (this.phase !== 'ready') return;
    if (this.durableSeq === this.requestedSeq && this.timer === null && !this.writeFailed) {
      this.setState({ status: 'saved', message: null });
    } else if (this.timer !== null && this.state.status !== 'error') {
      this.setState({ status: 'pending', message: null });
    }
  }

  // ---------------------------------------------------------------------------
  // File I/O
  // ---------------------------------------------------------------------------

  readonly exportBoard = async (): Promise<Result> => {
    try {
      const { document, ui } = this.store.getState();
      const file = makeBoardFile(document, ui.camera);
      const json = JSON.stringify(file, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      this.download(blob, boardFileName(document.name));
      return { ok: true, value: undefined };
    } catch {
      return { ok: false, error: 'The board could not be exported.' };
    }
  };

  readonly importBoard = async (file: File): Promise<Result> => {
    if (!this.state.hydrated) return { ok: false, error: 'The board is still loading. Try again in a moment.' };
    if (file.size > LIMITS.maxImportBytes) {
      return { ok: false, error: `The file is larger than ${formatMiB(LIMITS.maxImportBytes)}, so it cannot be imported.` };
    }
    let text: string;
    try {
      const bytes = await readFileBytes(file);
      if (bytes.length > LIMITS.maxImportBytes) {
        return { ok: false, error: `The file is larger than ${formatMiB(LIMITS.maxImportBytes)}, so it cannot be imported.` };
      }
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, error: 'The file could not be read as UTF-8 text.' };
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: 'The file is not valid JSON, so it cannot be imported.' };
    }
    const parsed = parseBoardFile(data, { validatedImages: this.validatedImages });
    if (!parsed.ok) return { ok: false, error: `The board could not be imported. ${parsed.error}` };
    // Replacement resets history; the store subscription schedules the save.
    this.store.getState().actions.replaceDocument(parsed.value.document, parsed.value.camera);
    return { ok: true, value: undefined };
  };

  readonly prepareImage = async (file: File): Promise<Result<ImageAsset>> => {
    try {
      const result = await prepareImageFile(file, this.store.getState().document, this.decodeImage);
      if (result.ok) this.validatedImages.add(result.value);
      return result;
    } catch {
      return { ok: false, error: 'The image could not be prepared.' };
    }
  };
}
