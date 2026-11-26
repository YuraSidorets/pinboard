/** Test helpers for the controls feature (tests only). */
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { TestViewport } from '@/core/testing';
import type { ImageAsset, PersistencePort, Result } from '@/core';
import { Controls } from './Controls';

export interface MockStorage extends PersistencePort {
  exportBoard: Mock<() => Promise<Result>>;
  importBoard: Mock<(file: File) => Promise<Result>>;
  prepareImage: Mock<(file: File) => Promise<Result<ImageAsset>>>;
  retryLoad: Mock<() => Promise<void>>;
  continueWithoutStorage: Mock<() => void>;
}

export function makeMockStorage(overrides: Partial<PersistencePort> = {}): MockStorage {
  return {
    hydrated: true,
    status: 'saved',
    message: null,
    exportBoard: vi.fn(async (): Promise<Result> => ({ ok: true, value: undefined })),
    importBoard: vi.fn(async (): Promise<Result> => ({ ok: true, value: undefined })),
    prepareImage: vi.fn(async (): Promise<Result<ImageAsset>> => ({ ok: false, error: 'not configured' })),
    retryLoad: vi.fn(async () => {}),
    continueWithoutStorage: vi.fn(),
    ...overrides,
  } as MockStorage;
}

export function renderControls(storage: PersistencePort = makeMockStorage()) {
  const utils = render(
    <TestViewport>
      <Controls storage={storage} />
    </TestViewport>,
  );
  return { ...utils, storage };
}
