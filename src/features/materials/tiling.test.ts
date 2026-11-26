import { describe, expect, it } from 'vitest';
import { MAX_ZOOM, MIN_ZOOM } from '@/core';
import type { Camera } from '@/core';
import { computeTileLayout, MAX_SCREEN_TILE, MIN_SCREEN_TILE, positiveModulo } from './tiling';

/** Deterministic pseudo-random sequence (LCG) for property-style checks. */
function* lcg(seed: number): Generator<number> {
  let s = seed >>> 0;
  for (;;) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    yield s / 2 ** 32;
  }
}

describe('positiveModulo', () => {
  it('returns values in [0, period) for positive and negative input', () => {
    expect(positiveModulo(37, 100)).toBe(37);
    expect(positiveModulo(-37, 100)).toBe(63);
    expect(positiveModulo(-100, 100)).toBe(0);
    expect(positiveModulo(-250, 100)).toBe(50);
    expect(positiveModulo(250, 100)).toBe(50);
    expect(positiveModulo(0, 100)).toBe(0);
  });

  it('normalizes -0 and float edge cases', () => {
    expect(Object.is(positiveModulo(-0, 10), 0)).toBe(true);
    expect(Object.is(positiveModulo(-200, 100), 0)).toBe(true);
    const r = positiveModulo(-1e-17, 10);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThan(10);
  });

  it('returns 0 for non-finite values or invalid periods', () => {
    expect(positiveModulo(Number.NaN, 10)).toBe(0);
    expect(positiveModulo(Number.POSITIVE_INFINITY, 10)).toBe(0);
    expect(positiveModulo(5, 0)).toBe(0);
    expect(positiveModulo(5, -10)).toBe(0);
    expect(positiveModulo(5, Number.NaN)).toBe(0);
  });
});

describe('computeTileLayout', () => {
  it('scales the tile with zoom and follows the camera translation', () => {
    expect(computeTileLayout({ x: 0, y: 0, zoom: 1 }, 100)).toEqual({ size: 100, x: 0, y: 0, lod: 1 });
    expect(computeTileLayout({ x: 30, y: 250, zoom: 2 }, 100)).toEqual({ size: 200, x: 30, y: 50, lod: 1 });
  });

  it('uses a stable offset for negative translations', () => {
    const a = computeTileLayout({ x: -37, y: -1234, zoom: 1 }, 100);
    expect(a.x).toBeCloseTo(63, 9);
    expect(a.y).toBeCloseTo(66, 9);
    // Panning by exactly one screen tile gives the same offset, so the texture does not jump.
    const b = computeTileLayout({ x: -37 - 100, y: -1234 + 300, zoom: 1 }, 100);
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.y).toBeCloseTo(a.y, 9);
  });

  it('moves the texture exactly with the camera for small pans', () => {
    const base = computeTileLayout({ x: -500.25, y: 10, zoom: 1.5 }, 131);
    const moved = computeTileLayout({ x: -500.25 + 7.5, y: 10 - 3, zoom: 1.5 }, 131);
    expect(positiveModulo(moved.x - base.x, base.size)).toBeCloseTo(7.5, 6);
    expect(positiveModulo(base.y - moved.y, base.size)).toBeCloseTo(3, 6);
  });

  it('applies the world offset in world units', () => {
    const t = computeTileLayout({ x: 0, y: 0, zoom: 2 }, 100, { worldOffset: { x: 10, y: -10 } });
    expect(t.x).toBeCloseTo(20, 9);
    expect(t.y).toBeCloseTo(180, 9);
  });

  it('keeps tile grid lines on world tile boundaries for any camera', () => {
    const rnd = lcg(42);
    const next = () => rnd.next().value as number;
    for (let i = 0; i < 500; i++) {
      const zoom = MIN_ZOOM + next() * (MAX_ZOOM - MIN_ZOOM);
      const camera: Camera = { x: (next() - 0.5) * 2e7, y: (next() - 0.5) * 2e5, zoom };
      const worldTile = 50 + Math.floor(next() * 400);
      const t = computeTileLayout(camera, worldTile);
      expect(Number.isFinite(t.size) && Number.isFinite(t.x) && Number.isFinite(t.y)).toBe(true);
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(t.size);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(t.size);
      // A world point on a (LOD-scaled) tile boundary lands on a screen grid line.
      const k = Math.floor((next() - 0.5) * 200);
      const worldX = k * worldTile * t.lod;
      const screenX = worldX * zoom + camera.x;
      const phase = positiveModulo(screenX - t.x, t.size);
      const distance = Math.min(phase, t.size - phase);
      // Absolute tolerance scaled to the magnitude of the translation (float precision).
      expect(distance).toBeLessThan(1e-6 * Math.max(1, Math.abs(camera.x)));
    }
  });

  it('keeps on-screen tile sizes finite and bounded from 10% to 400% zoom', () => {
    for (const worldTile of [83, 89, 97, 113, 131, 157, 211, 389]) {
      for (let zoom = MIN_ZOOM; zoom <= MAX_ZOOM + 1e-9; zoom += 0.05) {
        const t = computeTileLayout({ x: -12345.678, y: 9876.5, zoom }, worldTile);
        expect(Number.isFinite(t.size)).toBe(true);
        expect(t.size).toBeGreaterThanOrEqual(MIN_SCREEN_TILE);
        expect(t.size).toBeLessThanOrEqual(MAX_SCREEN_TILE);
        // LOD is always a power of two.
        expect(Number.isInteger(Math.log2(t.lod))).toBe(true);
      }
    }
  });

  it('uses LOD 1 in the normal zoom range', () => {
    for (const zoom of [0.5, 1, 2]) {
      expect(computeTileLayout({ x: 0, y: 0, zoom }, 131).lod).toBe(1);
    }
    expect(computeTileLayout({ x: 0, y: 0, zoom: 0.1 }, 131).lod).toBeGreaterThan(1);
    expect(computeTileLayout({ x: 0, y: 0, zoom: 4 }, 389).lod).toBeLessThan(1);
  });

  it('sanitizes invalid camera and tile input', () => {
    const t = computeTileLayout({ x: Number.NaN, y: Number.POSITIVE_INFINITY, zoom: Number.NaN }, Number.NaN);
    expect(Number.isFinite(t.size) && t.size > 0).toBe(true);
    expect(t.x).toBe(0);
    expect(t.y).toBe(0);
    const clamped = computeTileLayout({ x: 0, y: 0, zoom: 100 }, 100);
    expect(clamped.size).toBeLessThanOrEqual(MAX_SCREEN_TILE);
  });
});
