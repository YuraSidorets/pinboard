import { describe, expect, it } from 'vitest';
import {
  clientToWorld,
  fitCameraToNotes,
  getEffectiveNote,
  getNoteCorners,
  getPinWorld,
  getStringCurve,
  MAX_ZOOM,
  MIN_ZOOM,
  normalizeRotation,
  quadraticPoint,
  resolveFastener,
  sanitizeCamera,
  worldToClient,
  zoomAtClient,
} from './geometry';
import { makeTestTextNote } from './testing';
import type { Camera, Rect } from './types';

const rect: Rect = { left: 40, top: 30, width: 1000, height: 700 };
const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('T01 world/client coordinates', () => {
  const cameras: Camera[] = [
    { x: 0, y: 0, zoom: 1 },
    { x: 123.5, y: -77, zoom: 0.1 },
    { x: -5000, y: 2500, zoom: 4 },
    { x: 17, y: 9, zoom: 2.37 },
  ];
  const points = [
    { x: 0, y: 0 },
    { x: -1234.5, y: 987.25 },
    { x: 1_000_000, y: -1_000_000 },
  ];
  for (const camera of cameras) {
    it(`round-trips at zoom ${camera.zoom}`, () => {
      for (const p of points) {
        const c = worldToClient(p, rect, camera);
        const back = clientToWorld(c, rect, camera);
        close(back.x, p.x, 1e-6 * Math.max(1, Math.abs(p.x)));
        close(back.y, p.y, 1e-6 * Math.max(1, Math.abs(p.y)));
      }
    });
  }

  it('applies the viewport offset and camera translation in CSS px', () => {
    const camera = { x: 100, y: 50, zoom: 2 };
    expect(worldToClient({ x: 10, y: 20 }, rect, camera)).toEqual({ x: 40 + 100 + 20, y: 30 + 50 + 40 });
    expect(clientToWorld({ x: 160, y: 120 }, rect, camera)).toEqual({ x: 10, y: 20 });
  });

  it('keeps the world point under the cursor fixed when zooming', () => {
    const camera = { x: 37, y: -12, zoom: 1.3 };
    const cursor = { x: 612, y: 233 };
    const before = clientToWorld(cursor, rect, camera);
    const next = zoomAtClient(camera, cursor, rect, 2.6);
    expect(next.zoom).toBe(2.6);
    const after = clientToWorld(cursor, rect, next);
    close(after.x, before.x);
    close(after.y, before.y);
  });

  it('uses the clamped zoom and still preserves the cursor anchor', () => {
    const camera = { x: 0, y: 0, zoom: 3 };
    const cursor = { x: 300, y: 400 };
    const before = clientToWorld(cursor, rect, camera);
    const up = zoomAtClient(camera, cursor, rect, 50);
    expect(up.zoom).toBe(MAX_ZOOM);
    const afterUp = clientToWorld(cursor, rect, up);
    close(afterUp.x, before.x);
    close(afterUp.y, before.y);
    const down = zoomAtClient(camera, cursor, rect, 0.0001);
    expect(down.zoom).toBe(MIN_ZOOM);
    const afterDown = clientToWorld(cursor, rect, down);
    close(afterDown.x, before.x);
    close(afterDown.y, before.y);
  });

  it('sanitizes cameras', () => {
    expect(sanitizeCamera({ x: Number.NaN, y: 1e12, zoom: 99 })).toEqual({ x: 0, y: 10_000_000, zoom: MAX_ZOOM });
  });
});

describe('T02 rotation, fit and drag preview', () => {
  it('keeps the fastener fixed under rotation', () => {
    const note = makeTestTextNote({ x: 100, y: 50, width: 200, height: 100, anchor: { u: 0.5, v: 0.1 } });
    const pin = getPinWorld(note);
    expect(pin).toEqual({ x: 200, y: 60 });
    const rotated = { ...note, rotationDeg: 37 };
    expect(getPinWorld(rotated)).toEqual(pin);
    // Rotated corners stay equidistant from the pin.
    const flat = getNoteCorners(note);
    const turned = getNoteCorners(rotated);
    for (let i = 0; i < 4; i++) {
      close(Math.hypot(turned[i]!.x - pin.x, turned[i]!.y - pin.y), Math.hypot(flat[i]!.x - pin.x, flat[i]!.y - pin.y));
    }
  });

  it('rotates clockwise for positive degrees around the pin', () => {
    const note = makeTestTextNote({ x: 0, y: 0, width: 100, height: 100, anchor: { u: 0, v: 0 }, rotationDeg: 90 });
    const [, tr] = getNoteCorners(note);
    // Top-right (100,0) rotated +90° clockwise (y down) around (0,0) → (0,100).
    close(tr.x, 0);
    close(tr.y, 100);
  });

  it('fit includes rotated corners and respects insets', () => {
    const note = makeTestTextNote({ x: 0, y: 0, width: 400, height: 100, rotationDeg: 45 });
    const size = { width: 1000, height: 700 };
    const insets = { top: 60, right: 300, bottom: 40, left: 0 };
    const camera = fitCameraToNotes([note], size, insets);
    const r: Rect = { left: 0, top: 0, width: size.width, height: size.height };
    for (const corner of getNoteCorners(note)) {
      const c = worldToClient(corner, r, camera);
      expect(c.x).toBeGreaterThanOrEqual(insets.left - 1e-6);
      expect(c.x).toBeLessThanOrEqual(size.width - insets.right + 1e-6);
      expect(c.y).toBeGreaterThanOrEqual(insets.top - 1e-6);
      expect(c.y).toBeLessThanOrEqual(size.height - insets.bottom + 1e-6);
    }
  });

  it('fit returns the initial camera for an empty board and survives invalid insets', () => {
    expect(fitCameraToNotes([], { width: 800, height: 600 }, { top: 0, right: 0, bottom: 0, left: 0 })).toEqual({
      x: 0,
      y: 0,
      zoom: 1,
    });
    const note = makeTestTextNote({ x: 10, y: 10 });
    const cam = fitCameraToNotes([note], { width: 300, height: 200 }, { top: 500, right: 500, bottom: 500, left: 500 });
    expect(Number.isFinite(cam.x) && Number.isFinite(cam.y)).toBe(true);
    expect(cam.zoom).toBeGreaterThanOrEqual(MIN_ZOOM);
    expect(cam.zoom).toBeLessThanOrEqual(MAX_ZOOM);
  });

  it('fit clamps zoom for tiny and huge content', () => {
    const tiny = makeTestTextNote({ width: 80, height: 80 });
    expect(fitCameraToNotes([tiny], { width: 4000, height: 4000 }, { top: 0, right: 0, bottom: 0, left: 0 }).zoom).toBe(MAX_ZOOM);
    const far = [makeTestTextNote({ x: -900_000, y: 0 }), makeTestTextNote({ x: 900_000, y: 0 })];
    expect(fitCameraToNotes(far, { width: 1000, height: 700 }, { top: 0, right: 0, bottom: 0, left: 0 }).zoom).toBe(MIN_ZOOM);
  });

  it('getEffectiveNote overlays preview and keeps references for unaffected notes', () => {
    const a = makeTestTextNote({ id: 'a', x: 0, y: 0 });
    const b = makeTestTextNote({ id: 'b', x: 10, y: 10 });
    const preview = { noteId: 'a', x: 55, y: -20 };
    expect(getEffectiveNote(b, preview)).toBe(b);
    expect(getEffectiveNote(a, null)).toBe(a);
    const moved = getEffectiveNote(a, preview);
    expect(moved).not.toBe(a);
    expect(getPinWorld(moved)).toEqual({ x: 55 + 120, y: -20 + 160 * 0.08 });
  });

  it('getEffectiveNote overlays a resize preview size, so the pin follows the new size', () => {
    const a = makeTestTextNote({ id: 'a', x: 0, y: 0, width: 240, height: 160 });
    const resized = getEffectiveNote(a, { noteId: 'a', x: 10, y: 20, width: 300, height: 100 });
    expect(resized).toMatchObject({ x: 10, y: 20, width: 300, height: 100 });
    expect(getPinWorld(resized)).toEqual({ x: 10 + 150, y: 20 + 100 * 0.08 });
    // Same values as the committed note: the original reference.
    expect(getEffectiveNote(a, { noteId: 'a', x: 0, y: 0, width: 240, height: 160 })).toBe(a);
    // Only one dimension given: the other comes from the note.
    expect(getEffectiveNote(a, { noteId: 'a', x: 0, y: 0, width: 200 })).toMatchObject({ width: 200, height: 160 });
  });
});

describe('fastener resolution and string curve', () => {
  it('resolves auto by material and keeps explicit choices', () => {
    expect(resolveFastener('auto', 'cork')).toBe('pin');
    expect(resolveFastener('auto', 'magnetic')).toBe('magnet');
    expect(resolveFastener('pin', 'magnetic')).toBe('pin');
    expect(resolveFastener('magnet', 'cork')).toBe('magnet');
  });

  it('computes sag from distance and slack', () => {
    const straight = getStringCurve({ x: 0, y: 0 }, { x: 100, y: 0 }, 0);
    expect(straight.sag).toBe(0);
    expect(straight.control).toEqual({ x: 50, y: 0 });
    const sagged = getStringCurve({ x: 0, y: 0 }, { x: 100, y: 0 }, 1);
    close(sagged.sag, 22);
    expect(sagged.control.y).toBeCloseTo(44);
    // Midpoint of the curve dips by exactly `sag`.
    close(quadraticPoint(sagged, 0.5).y, 22);
    const capped = getStringCurve({ x: 0, y: 0 }, { x: 2000, y: 0 }, 0.5);
    close(capped.sag, 48);
  });

  it('normalizes rotation into [-180, 180)', () => {
    expect(normalizeRotation(180)).toBe(-180);
    expect(normalizeRotation(-180)).toBe(-180);
    expect(normalizeRotation(540)).toBe(-180);
    expect(normalizeRotation(190)).toBe(-170);
    expect(normalizeRotation(-190)).toBe(170);
    expect(normalizeRotation(0)).toBe(0);
  });
});
