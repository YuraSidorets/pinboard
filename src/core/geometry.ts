/**
 * Pure coordinate helpers. Normative source: docs/02-architecture-contract.md §6, §9.
 *
 * viewportX = worldX * zoom + camera.x
 * worldX    = (clientX - rect.left - camera.x) / zoom
 */
import { DEFAULT_CAMERA, LIMITS } from './defaults';
import type {
  Camera,
  FastenerKind,
  Insets,
  Material,
  Note,
  Rect,
  UIState,
  Vec2,
} from './types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

/** Screen padding (CSS px) kept around content by `fitCameraToNotes`. */
export const FIT_PADDING = 48;
/** Fallback padding when the supplied insets leave no usable area. */
export const FIT_FALLBACK_PADDING = 16;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_CAMERA.zoom;
  return clamp(zoom, MIN_ZOOM, MAX_ZOOM);
}

/** Normalize degrees into [-180, 180). */
export function normalizeRotation(deg: number): number {
  const r = (((deg + 180) % 360) + 360) % 360 - 180;
  // Avoid -0 so equality checks stay simple.
  return r === 0 ? 0 : r;
}

export function clientToWorld(point: Vec2, rect: Rect, camera: Camera): Vec2 {
  return {
    x: (point.x - rect.left - camera.x) / camera.zoom,
    y: (point.y - rect.top - camera.y) / camera.zoom,
  };
}

export function worldToClient(point: Vec2, rect: Rect, camera: Camera): Vec2 {
  return {
    x: point.x * camera.zoom + camera.x + rect.left,
    y: point.y * camera.zoom + camera.y + rect.top,
  };
}

/**
 * Zoom so the world point under `point` (client coordinates) stays fixed.
 * Uses the actual clamped zoom.
 */
export function zoomAtClient(camera: Camera, point: Vec2, rect: Rect, zoom: number): Camera {
  const nextZoom = clampZoom(zoom);
  const world = clientToWorld(point, rect, camera);
  const localX = point.x - rect.left;
  const localY = point.y - rect.top;
  return {
    x: localX - world.x * nextZoom,
    y: localY - world.y * nextZoom,
    zoom: nextZoom,
  };
}

/**
 * Overlay the transient drag position and, for a resize preview, the size.
 * Returns the original reference when unaffected.
 */
export function getEffectiveNote(note: Note, preview: UIState['dragPreview']): Note {
  if (!preview || preview.noteId !== note.id) return note;
  const width = preview.width ?? note.width;
  const height = preview.height ?? note.height;
  if (preview.x === note.x && preview.y === note.y && width === note.width && height === note.height) {
    return note;
  }
  return { ...note, x: preview.x, y: preview.y, width, height };
}

/** Fastener world position. Invariant under rotation because notes rotate around it. */
export function getPinWorld(note: Note): Vec2 {
  return {
    x: note.x + note.width * note.anchor.u,
    y: note.y + note.height * note.anchor.v,
  };
}

export function resolveFastener(kind: FastenerKind, material: Material): 'pin' | 'magnet' {
  if (kind === 'pin' || kind === 'magnet') return kind;
  return material === 'magnetic' ? 'magnet' : 'pin';
}

/** Rotate `p` around `pivot` by `deg` (positive = clockwise on screen, +y down). */
export function rotateAround(p: Vec2, pivot: Vec2, deg: number): Vec2 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - pivot.x;
  const dy = p.y - pivot.y;
  return { x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
}

/** World positions of the four rotated corners: TL, TR, BR, BL. */
export function getNoteCorners(note: Note): [Vec2, Vec2, Vec2, Vec2] {
  const pivot = getPinWorld(note);
  const { x, y, width: w, height: h, rotationDeg } = note;
  return [
    rotateAround({ x, y }, pivot, rotationDeg),
    rotateAround({ x: x + w, y }, pivot, rotationDeg),
    rotateAround({ x: x + w, y: y + h }, pivot, rotationDeg),
    rotateAround({ x, y: y + h }, pivot, rotationDeg),
  ];
}

/** Axis-aligned world bounds of rotated notes, or null for an empty list. */
export function getNotesBounds(notes: readonly Note[]): Rect | null {
  if (notes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const note of notes) {
    for (const c of getNoteCorners(note)) {
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
    }
  }
  return { left: minX, top: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Camera that shows every note (rotated corners included) inside the area left
 * free by `insets`, with `FIT_PADDING` around it. Empty board → initial camera.
 */
export function fitCameraToNotes(
  notes: readonly Note[],
  size: { width: number; height: number },
  insets: Insets,
): Camera {
  const bounds = getNotesBounds(notes);
  if (!bounds) return { ...DEFAULT_CAMERA };

  let left = insets.left + FIT_PADDING;
  let top = insets.top + FIT_PADDING;
  let width = size.width - insets.left - insets.right - 2 * FIT_PADDING;
  let height = size.height - insets.top - insets.bottom - 2 * FIT_PADDING;
  const valid = [left, top, width, height].every(Number.isFinite) && width > 0 && height > 0;
  if (!valid) {
    left = FIT_FALLBACK_PADDING;
    top = FIT_FALLBACK_PADDING;
    width = Math.max(1, size.width - 2 * FIT_FALLBACK_PADDING);
    height = Math.max(1, size.height - 2 * FIT_FALLBACK_PADDING);
  }

  const bw = Math.max(bounds.width, 1);
  const bh = Math.max(bounds.height, 1);
  const zoom = clampZoom(Math.min(width / bw, height / bh));
  const cx = bounds.left + bounds.width / 2;
  const cy = bounds.top + bounds.height / 2;
  return {
    x: left + width / 2 - cx * zoom,
    y: top + height / 2 - cy * zoom,
    zoom,
  };
}

/** Clamp a camera to valid values (finite, zoom range, translation bound). */
export function sanitizeCamera(camera: Camera): Camera {
  const t = LIMITS.cameraTranslation;
  return {
    x: Number.isFinite(camera.x) ? clamp(camera.x, -t, t) : 0,
    y: Number.isFinite(camera.y) ? clamp(camera.y, -t, t) : 0,
    zoom: clampZoom(camera.zoom),
  };
}

// ---------------------------------------------------------------------------
// Yarn geometry (§9) — shared so strings and tests agree on the curve.
// ---------------------------------------------------------------------------

export const MAX_SAG = 96;
export const SAG_FACTOR = 0.22;

export interface StringCurve {
  from: Vec2;
  control: Vec2;
  to: Vec2;
  sag: number;
}

/** Quadratic Bézier with downward world sag: sag = min(96, 0.22*d) * slack. */
export function getStringCurve(from: Vec2, to: Vec2, slack: number): StringCurve {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  const sag = Math.min(MAX_SAG, SAG_FACTOR * d) * clamp(slack, 0, 1);
  return {
    from,
    to,
    sag,
    control: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 2 * sag },
  };
}

/** SVG path data for a string curve (world units). */
export function stringPathData(curve: StringCurve): string {
  const { from, control, to } = curve;
  return `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`;
}

/** Point on a quadratic Bézier at t∈[0,1]. */
export function quadraticPoint(curve: StringCurve, t: number): Vec2 {
  const mt = 1 - t;
  return {
    x: mt * mt * curve.from.x + 2 * mt * t * curve.control.x + t * t * curve.to.x,
    y: mt * mt * curve.from.y + 2 * mt * t * curve.control.y + t * t * curve.to.y,
  };
}
