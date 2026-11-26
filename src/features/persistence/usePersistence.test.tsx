import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBoardStore } from '@/core';
import type { BoardFile, PersistencePort } from '@/core';
import { makeTestBoard, resetTestStore } from '@/core/testing';
import { makeBoardFile } from './board-file';
import type { PersistenceOptions } from './controller';
import { createIndexedDbStorage } from './snapshot-storage';
import type { SnapshotStorage } from './snapshot-storage';
import { MemoryStorage, namedError } from './test-helpers';
import { usePersistence } from './usePersistence';

let port: PersistencePort | null = null;

function Harness(props: { options: PersistenceOptions }) {
  const storage = usePersistence(props.options);
  port = storage;
  return (
    <div>
      <span data-testid="status">{storage.status}</span>
      <span data-testid="hydrated">{String(storage.hydrated)}</span>
      <span data-testid="message">{storage.message ?? ''}</span>
    </div>
  );
}

function renderHarness(options: PersistenceOptions) {
  return render(
    <StrictMode>
      <Harness options={{ debounceMs: 20, ...options }} />
    </StrictMode>,
  );
}

const status = () => screen.getByTestId('status').textContent;
const hydrated = () => screen.getByTestId('hydrated').textContent === 'true';

beforeEach(() => {
  resetTestStore();
  port = null;
});

describe('usePersistence', () => {
  it('hydrates once under Strict Mode and applies the stored board once', async () => {
    const storage = new MemoryStorage(makeBoardFile(makeTestBoard(), { x: 4, y: 5, zoom: 1.25 }));
    storage.holdReads();
    const replace = vi.spyOn(useBoardStore.getState().actions, 'replaceDocument');
    renderHarness({ storage });
    expect(status()).toBe('loading');
    expect(hydrated()).toBe(false);
    await act(async () => storage.releaseRead());
    await waitFor(() => expect(hydrated()).toBe(true));
    expect(status()).toBe('saved');
    expect(storage.readCount).toBe(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(useBoardStore.getState().ui.camera).toEqual({ x: 4, y: 5, zoom: 1.25 });
    replace.mockRestore();
  });

  it('restores the document and camera after a reload (real fake-IndexedDB)', async () => {
    const factory = new IDBFactory();
    const first = renderHarness({ storage: createIndexedDbStorage(factory) });
    await waitFor(() => expect(status()).toBe('saved'));

    act(() => {
      const actions = useBoardStore.getState().actions;
      actions.addTextNote({ x: 120, y: 80 });
      actions.setCamera({ x: -50, y: 25, zoom: 2 });
      actions.select(null);
    });
    expect(status()).toBe('pending');
    await waitFor(() => expect(status()).toBe('saved'));
    const savedDocument = useBoardStore.getState().document;
    first.unmount();

    // Simulate a page reload: fresh store state and a new hook instance and connection.
    resetTestStore();
    renderHarness({ storage: createIndexedDbStorage(factory) });
    await waitFor(() => expect(hydrated()).toBe(true));
    const state = useBoardStore.getState();
    expect(state.document).toEqual(savedDocument);
    expect(state.ui.camera).toEqual({ x: -50, y: 25, zoom: 2 });
    expect(state.history).toEqual({ past: [], future: [] });
    expect(state.ui.selection).toBeNull();
    expect(state.ui.dragPreview).toBeNull();
  });

  it('does not overwrite a corrupt IndexedDB record, before or after continuing without storage', async () => {
    const factory = new IDBFactory();
    const seed = createIndexedDbStorage(factory);
    const corrupt = { ...makeBoardFile(makeTestBoard(), { x: 0, y: 0, zoom: 1 }), version: 99 } as unknown as BoardFile;
    await seed.write(corrupt);
    seed.close();

    const storage = createIndexedDbStorage(factory);
    renderHarness({ storage });
    await waitFor(() => expect(status()).toBe('error'));
    expect(hydrated()).toBe(false);
    expect(screen.getByTestId('message').textContent).toMatch(/format version 99/);

    await act(async () => port!.retryLoad());
    expect(status()).toBe('error');

    act(() => port!.continueWithoutStorage());
    expect(status()).toBe('disabled');
    expect(hydrated()).toBe(true);
    act(() => {
      useBoardStore.getState().actions.addTextNote({ x: 0, y: 0 });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    await expect(storage.read()).resolves.toEqual(corrupt);
    expect(status()).toBe('disabled');
  });

  it('shows a write failure without claiming success and keeps export available', async () => {
    const inner = new MemoryStorage();
    let failWrites = false;
    const storage: SnapshotStorage = {
      read: () => inner.read(),
      write: async (file) => {
        if (failWrites) throw namedError('QuotaExceededError');
        return inner.write(file);
      },
      close: () => {},
    };
    const downloads: string[] = [];
    renderHarness({ storage, download: (_blob, name) => downloads.push(name) });
    await waitFor(() => expect(status()).toBe('saved'));

    failWrites = true;
    act(() => {
      useBoardStore.getState().actions.addTextNote({ x: 0, y: 0 });
    });
    await waitFor(() => expect(status()).toBe('error'));
    expect(screen.getByTestId('message').textContent).toMatch(/storage is full/);
    expect(hydrated()).toBe(true);

    const result = await act(async () => port!.exportBoard());
    expect(result.ok).toBe(true);
    expect(downloads).toEqual(['Untitled-board.pinboard.json']);
  });

  it('keeps the port identity stable while the state is unchanged', async () => {
    const storage = new MemoryStorage();
    const { rerender } = renderHarness({ storage });
    await waitFor(() => expect(status()).toBe('saved'));
    const before = port;
    rerender(
      <StrictMode>
        <Harness options={{ storage }} />
      </StrictMode>,
    );
    expect(port).toBe(before);
  });
});
