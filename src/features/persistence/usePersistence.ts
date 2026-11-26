/**
 * FOUNDATION STUB. Owned by agent 06 (feature/persistence), who replaces it.
 * Reports storage as disabled; nothing is saved or loaded.
 */
import { useMemo } from 'react';
import type { PersistencePort, Result } from '@/core';

const notImplemented = async (): Promise<{ ok: false; error: string }> => ({
  ok: false,
  error: 'Persistence is not implemented in this development build.',
});

export function usePersistence(): PersistencePort {
  return useMemo<PersistencePort>(
    () => ({
      hydrated: true,
      status: 'disabled',
      message: 'Persistence is not implemented in this development build.',
      exportBoard: (): Promise<Result> => notImplemented(),
      importBoard: (): Promise<Result> => notImplemented(),
      prepareImage: () => notImplemented(),
      retryLoad: async () => {},
      continueWithoutStorage: () => {},
    }),
    [],
  );
}
