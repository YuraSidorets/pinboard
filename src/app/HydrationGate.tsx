import type { PersistencePort } from '@/core';

/** Shown until the stored board loads, or when loading fails. */
export function HydrationGate({ storage }: { storage: PersistencePort }) {
  if (storage.status === 'error') {
    return (
      <div
        className="app-gate"
        role="alertdialog"
        aria-labelledby="gate-title"
        aria-describedby="gate-message"
        data-board-ui
      >
        <h1 id="gate-title" className="app-gate__title">
          The saved board could not be opened
        </h1>
        <p id="gate-message" className="app-gate__message">
          {storage.message ?? 'An unknown storage error occurred.'} Your saved data is left unchanged.
        </p>
        <div className="app-gate__actions">
          <button type="button" className="chrome-button" onClick={() => void storage.retryLoad()}>
            Retry
          </button>
          <button type="button" className="chrome-button" onClick={() => storage.continueWithoutStorage()}>
            Continue without saving
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="app-gate" role="status" aria-live="polite">
      <p className="app-gate__message">Opening your board…</p>
    </div>
  );
}
