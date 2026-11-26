/**
 * Strings-local helpers on top of the shared yarn geometry (contract §9).
 * Pin positions and the curve itself come from `@/core`; nothing is duplicated.
 */
import { getEffectiveNote, getPinWorld, getStringCurve } from '@/core';
import type { Note, StringCurve, UIState, Vec2 } from '@/core';

/** Minimum hit-stroke width in CSS px. */
export const MIN_HIT_CSS_PX = 12;

/** Hit stroke width in world units: max(width, 12 / zoom). */
export function getHitWidth(width: number, zoom: number): number {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.max(width, MIN_HIT_CSS_PX / safeZoom);
}

function isFiniteVec(p: Vec2): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/**
 * Curve between two notes' fastener centers, using the effective (drag
 * preview) note positions. Returns null when the data cannot form a path.
 */
export function getConnectionCurve(
  from: Note | undefined,
  to: Note | undefined,
  slack: number,
  preview: UIState['dragPreview'] = null,
): StringCurve | null {
  if (!from || !to) return null;
  const a = getPinWorld(getEffectiveNote(from, preview));
  const b = getPinWorld(getEffectiveNote(to, preview));
  if (!isFiniteVec(a) || !isFiniteVec(b)) return null;
  return getStringCurve(a, b, Number.isFinite(slack) ? slack : 0);
}

/** Curve from a source fastener to a free world point (connect draft). */
export function getDraftCurve(source: Vec2, pointer: Vec2, slack: number): StringCurve | null {
  if (!isFiniteVec(source) || !isFiniteVec(pointer)) return null;
  return getStringCurve(source, pointer, slack);
}
