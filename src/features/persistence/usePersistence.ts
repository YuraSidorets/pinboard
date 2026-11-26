/**
 * Public persistence hook (contract §7). The app root calls it exactly once.
 * It owns hydration, autosave, JSON import/export and photo preparation.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { PersistencePort } from '@/core';
import { PersistenceController } from './controller';
import type { PersistenceOptions } from './controller';

/**
 * @param options Test seams only (storage, store, timing, decoder, download).
 * The app calls it without arguments. Options are read once on first render.
 */
export function usePersistence(options?: PersistenceOptions): PersistencePort {
  const [controller] = useState(() => new PersistenceController(options));

  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);

  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  return useMemo<PersistencePort>(
    () => ({
      hydrated: state.hydrated,
      status: state.status,
      message: state.message,
      exportBoard: controller.exportBoard,
      importBoard: controller.importBoard,
      prepareImage: controller.prepareImage,
      retryLoad: controller.retryLoad,
      continueWithoutStorage: controller.continueWithoutStorage,
    }),
    [state, controller],
  );
}
