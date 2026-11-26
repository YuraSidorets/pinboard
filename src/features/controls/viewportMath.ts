/**
 * Pure helpers for camera commands issued by the controls. They account for
 * the floating UI so "center" and "fit" refer to the usable board area.
 */
import { clampZoom, fitCameraToNotes, zoomAtClient } from '@/core';
import type { Camera, Insets, Note, Rect, Vec2 } from '@/core';

/** Space taken by the top toolbar row. */
export const TOP_INSET = 64;
/** Space taken by the board bar and toolbar rows on narrow screens. */
export const NARROW_TOP_INSET = 120;
/** Space taken by the status and zoom row. */
export const BOTTOM_INSET = 56;
/** Free margin on the left and right edges. */
export const SIDE_INSET = 16;
/** Width of the open inspector panel plus its margin. */
export const PANEL_INSET = 344;
/** Below this viewport width the inspector overlays the board as a sheet. */
export const NARROW_WIDTH = 760;
/** Multiplicative step for zoom in and zoom out. */
export const ZOOM_STEP = 1.25;

/** Viewport-local insets that the floating UI covers. */
export function getChromeInsets(rect: Rect, panelOpen: boolean): Insets {
  const wide = rect.width >= NARROW_WIDTH;
  return {
    // On narrow screens the toolbar sits below the board bar.
    top: wide ? TOP_INSET : NARROW_TOP_INSET,
    bottom: BOTTOM_INSET,
    left: SIDE_INSET,
    right: panelOpen && wide ? PANEL_INSET : SIDE_INSET,
  };
}

/** Client-space center of the usable area; falls back to the rect center. */
export function usableCenterClient(rect: Rect, insets: Insets): Vec2 {
  const width = rect.width - insets.left - insets.right;
  const height = rect.height - insets.top - insets.bottom;
  if (!(width > 0) || !(height > 0)) {
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }
  return { x: rect.left + insets.left + width / 2, y: rect.top + insets.top + height / 2 };
}

/** Next zoom level in a direction, rounded to avoid float drift, clamped. */
export function steppedZoom(zoom: number, direction: 1 | -1): number {
  const raw = direction > 0 ? zoom * ZOOM_STEP : zoom / ZOOM_STEP;
  // Snap to 100% when a step crosses it, so the user can return to it.
  if ((zoom < 1 && raw > 1) || (zoom > 1 && raw < 1)) return 1;
  return clampZoom(Math.round(raw * 1000) / 1000);
}

/** Camera after zooming around the usable center (its world point stays fixed). */
export function zoomAroundUsableCenter(camera: Camera, rect: Rect, insets: Insets, zoom: number): Camera {
  return zoomAtClient(camera, usableCenterClient(rect, insets), rect, zoom);
}

/** Camera that fits all notes inside the usable area. */
export function fitCamera(notes: readonly Note[], rect: Rect, insets: Insets): Camera {
  return fitCameraToNotes(notes, { width: rect.width, height: rect.height }, insets);
}

/** Format a zoom factor as a whole percentage. */
export function formatZoom(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}
