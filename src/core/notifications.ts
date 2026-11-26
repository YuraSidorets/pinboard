/**
 * Transient user feedback (§5). Not part of the document.
 *
 * Usage from any feature:
 *   import { notify } from '@/core';
 *   const result = actions.chooseConnectEndpoint(id);
 *   if (!result.ok) notify(result.error, 'error');
 *
 * The app renders `<ToastHost />` (src/app/ToastHost.tsx), which reads
 * `useNotifications`. Tests can read `getNotifications()` or call
 * `clearNotifications()` between cases.
 */
import { create } from 'zustand';

export type NotificationKind = 'info' | 'error';
export interface Notification {
  id: number;
  message: string;
  kind: NotificationKind;
}

interface NotificationState {
  items: Notification[];
}

const MAX_VISIBLE = 4;
const TIMEOUT_MS: Record<NotificationKind, number> = { info: 3500, error: 7000 };

const useNotificationStore = create<NotificationState>(() => ({ items: [] }));
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

export function notify(message: string, kind: NotificationKind = 'info'): number {
  const id = nextId++;
  useNotificationStore.setState((s) => {
    // Collapse an identical message already visible instead of stacking it.
    const items = s.items.filter((n) => !(n.message === message && n.kind === kind));
    return { items: [...items, { id, message, kind }].slice(-MAX_VISIBLE) };
  });
  timers.set(
    id,
    setTimeout(() => dismissNotification(id), TIMEOUT_MS[kind]),
  );
  return id;
}

export function dismissNotification(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) clearTimeout(timer);
  timers.delete(id);
  useNotificationStore.setState((s) => ({ items: s.items.filter((n) => n.id !== id) }));
}

export function clearNotifications(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  useNotificationStore.setState({ items: [] });
}

export function getNotifications(): readonly Notification[] {
  return useNotificationStore.getState().items;
}

export function useNotifications(): readonly Notification[] {
  return useNotificationStore((s) => s.items);
}
