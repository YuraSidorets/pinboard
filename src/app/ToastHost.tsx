import { dismissNotification, useNotifications } from '@/core';

/** Renders transient notifications from `notify()` (src/core/notifications.ts). */
export function ToastHost() {
  const items = useNotifications();
  return (
    <div className="toast-host" data-board-ui aria-live="polite" role="status">
      {items.map((n) => (
        <div key={n.id} className={`toast toast--${n.kind}`} role={n.kind === 'error' ? 'alert' : undefined}>
          <span className="toast__message">{n.message}</span>
          <button
            type="button"
            className="toast__close"
            aria-label="Dismiss notification"
            onClick={() => dismissNotification(n.id)}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
