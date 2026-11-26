import { useEffect } from 'react';
import type { RefObject } from 'react';

const ISOLATED_EVENTS = ['pointerdown', 'wheel', 'dblclick'] as const;

/**
 * Stops board gesture events that start on a floating UI region from bubbling
 * to the viewport. The viewport also routes by `closest('[data-board-ui]')`;
 * this keeps bubble-phase board handlers from seeing UI clicks and scrolls.
 * Default actions (focus, scrolling a panel) are not prevented.
 */
export function useIsolatedEvents(ref: RefObject<HTMLElement | null>, active = true): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const stop = (event: Event) => event.stopPropagation();
    for (const type of ISOLATED_EVENTS) el.addEventListener(type, stop);
    return () => {
      for (const type of ISOLATED_EVENTS) el.removeEventListener(type, stop);
    };
  }, [ref, active]);
}
