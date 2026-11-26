/**
 * Pure helpers for viewport gesture routing and wheel zoom.
 * Normative source: docs/02-architecture-contract.md §6 and §8.
 */
import { clamp } from '@/core';

/** Blank-surface primary drag starts a pan after this distance (CSS px). */
export const PAN_THRESHOLD_PX = 4;

/** Zoom sensitivity per normalized wheel pixel (mouse wheel, trackpad scroll). */
export const WHEEL_ZOOM_SENSITIVITY = 0.0015;
/** Zoom sensitivity per pixel for pinch gestures (browsers send them as ctrl+wheel). */
export const PINCH_ZOOM_SENSITIVITY = 0.01;
/** Largest wheel delta (CSS px) applied by one event, so one notch never jumps too far. */
export const MAX_WHEEL_DELTA_PX = 120;
/** CSS px for one wheel "line" (`deltaMode === 1`). */
export const WHEEL_LINE_PX = 16;

const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;

/** Convert a wheel delta to CSS pixels for any `deltaMode`. */
export function normalizeWheelDelta(delta: number, deltaMode: number, pageSizePx: number): number {
  if (!Number.isFinite(delta)) return 0;
  if (deltaMode === DOM_DELTA_LINE) return delta * WHEEL_LINE_PX;
  if (deltaMode === DOM_DELTA_PAGE) return delta * (pageSizePx > 0 ? pageSizePx : 800);
  return delta;
}

/**
 * Multiplicative zoom factor for a normalized wheel delta.
 * Positive delta (scroll down / pinch in) zooms out. Opposite deltas cancel exactly.
 */
export function wheelZoomFactor(deltaPx: number, pinch: boolean): number {
  const limited = clamp(deltaPx, -MAX_WHEEL_DELTA_PX, MAX_WHEEL_DELTA_PX);
  const sensitivity = pinch ? PINCH_ZOOM_SENSITIVITY : WHEEL_ZOOM_SENSITIVITY;
  return Math.exp(-limited * sensitivity);
}

function asElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

/** Toolbar, inspector, dialogs, native inputs and active editors. The viewport never claims these. */
export function isUiOrEditorTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  return el !== null && el.closest('[data-board-ui], [data-board-editor]') !== null;
}

/** Note cards, fasteners and string hit paths. Their own feature owns plain primary presses. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  return el !== null && el.closest('[data-board-interactive]') !== null;
}

/** True for elements where Space types text or activates a native control. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  return el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"]') !== null;
}

/** True when a modal dialog is open or the target is inside a dialog. */
export function isDialogActive(target: EventTarget | null, doc: Document): boolean {
  const el = asElement(target);
  if (el && el.closest('dialog, [role="dialog"], [role="alertdialog"]') !== null) return true;
  return doc.querySelector('dialog[open], [aria-modal="true"]') !== null;
}

export function isSpaceKey(event: KeyboardEvent): boolean {
  return event.code === 'Space' || event.key === ' ';
}
