/**
 * Pure math for direct resize handles (P1, approved).
 *
 * A card rotates around its fastener anchor (contract §6). The anchor is a
 * normalized point (u, v), so it moves when the size changes. To keep the edge
 * or corner opposite the dragged handle fixed on screen, the new top-left x/y
 * is solved from the fixed point's rotated world position:
 *
 *   world(F) = P + R(θ) · ((fx − u)·w, (fy − v)·h),   P = (x + u·w, y + v·h)
 *
 * where (fx, fy) are the fixed point's normalized coordinates in the card.
 */
import { LIMITS, clamp, rotateAround } from '@/core';
import type { Anchor, Vec2 } from '@/core';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/** Edges first, corners last, so corners stack above edges where they overlap. */
export const RESIZE_HANDLES: readonly ResizeHandle[] = ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw'];

export const RESIZE_HANDLE_LABELS: Readonly<Record<ResizeHandle, string>> = {
  nw: 'Resize from top-left corner',
  n: 'Resize from top edge',
  ne: 'Resize from top-right corner',
  e: 'Resize from right edge',
  se: 'Resize from bottom-right corner',
  s: 'Resize from bottom edge',
  sw: 'Resize from bottom-left corner',
  w: 'Resize from left edge',
};

/** The unrotated card geometry a resize works on. */
export interface ResizeFrame {
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg: number;
  anchor: Anchor;
}

export interface ResizeGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Axis = -1 | 0 | 1;

/** Which edges a handle moves: -1 = left/top, 1 = right/bottom, 0 = none. */
export function handleAxes(handle: ResizeHandle): { ax: Axis; ay: Axis } {
  const ax: Axis = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
  const ay: Axis = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
  return { ax, ay };
}

/**
 * Normalized card coordinates of the point that stays fixed: the opposite
 * corner, or a corner of the opposite edge. For an edge handle the other
 * dimension does not change, so the whole opposite edge stays fixed.
 */
function fixedFraction(axis: Axis): number {
  return axis === -1 ? 1 : 0;
}

/** Rotated world position of a normalized point (fx, fy) of a card. */
export function cardPointWorld(frame: ResizeFrame, fx: number, fy: number): Vec2 {
  const pivot = {
    x: frame.x + frame.width * frame.anchor.u,
    y: frame.y + frame.height * frame.anchor.v,
  };
  return rotateAround(
    { x: frame.x + frame.width * fx, y: frame.y + frame.height * fy },
    pivot,
    frame.rotationDeg,
  );
}

/** World position of the point that must not move while `handle` is dragged. */
export function fixedPointWorld(frame: ResizeFrame, handle: ResizeHandle): Vec2 {
  const { ax, ay } = handleAxes(handle);
  return cardPointWorld(frame, fixedFraction(ax), fixedFraction(ay));
}

/** Rotate a world vector into the card's local (unrotated) frame. */
export function toLocalDelta(delta: Vec2, rotationDeg: number): Vec2 {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: delta.x * cos + delta.y * sin, y: -delta.x * sin + delta.y * cos };
}

const clampDimension = (v: number) => clamp(v, LIMITS.minDimension, LIMITS.maxDimension);
const clampCoordinate = (v: number) => clamp(v, -LIMITS.coordinate, LIMITS.coordinate);

/**
 * New geometry after dragging `handle` by `worldDelta` (world px, from the
 * press point). Width and height are clamped to the dimension limits; the
 * position is then solved from the clamped size, so the opposite edge stays
 * fixed even while clamping. Returns the start values exactly when the size
 * does not change.
 */
export function resizeFromHandle(start: ResizeFrame, handle: ResizeHandle, worldDelta: Vec2): ResizeGeometry {
  const { ax, ay } = handleAxes(handle);
  const local = toLocalDelta(worldDelta, start.rotationDeg);
  const width = ax === 0 ? start.width : clampDimension(start.width + ax * local.x);
  const height = ay === 0 ? start.height : clampDimension(start.height + ay * local.y);
  if (width === start.width && height === start.height) {
    return { x: start.x, y: start.y, width, height };
  }

  const fx = fixedFraction(ax);
  const fy = fixedFraction(ay);
  const fixed = cardPointWorld(start, fx, fy);
  const { u, v } = start.anchor;
  // Offset of the fixed point from the pivot in the new card, rotated.
  const offset = rotateAround({ x: (fx - u) * width, y: (fy - v) * height }, { x: 0, y: 0 }, start.rotationDeg);
  const pivotX = fixed.x - offset.x;
  const pivotY = fixed.y - offset.y;
  return {
    x: clampCoordinate(pivotX - u * width),
    y: clampCoordinate(pivotY - v * height),
    width,
    height,
  };
}

export type ResizeCursor = 'ew-resize' | 'ns-resize' | 'nwse-resize' | 'nesw-resize';

/** Resize cursor closest to the handle's on-screen direction for a rotation. */
export function handleCursor(handle: ResizeHandle, rotationDeg: number): ResizeCursor {
  const { ax, ay } = handleAxes(handle);
  const deg = (Math.atan2(ay, ax) * 180) / Math.PI + rotationDeg;
  // Directions repeat every 180°; snap to the nearest 45° step.
  const step = ((Math.round(deg / 45) % 4) + 4) % 4;
  return (['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const)[step]!;
}
