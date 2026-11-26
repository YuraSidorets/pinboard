import { describe, expect, it } from 'vitest';
import { LIMITS, rotateAround } from '@/core';
import {
  RESIZE_HANDLES,
  cardPointWorld,
  fixedPointWorld,
  handleAxes,
  handleCursor,
  resizeFromHandle,
  toLocalDelta,
} from './resize-geometry';
import type { ResizeFrame, ResizeHandle } from './resize-geometry';

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const closeVec = (a: { x: number; y: number }, b: { x: number; y: number }, eps = 1e-6) => {
  close(a.x, b.x, eps);
  close(a.y, b.y, eps);
};

const frame = (partial: Partial<ResizeFrame> = {}): ResizeFrame => ({
  x: 100,
  y: 50,
  width: 240,
  height: 160,
  rotationDeg: 0,
  anchor: { u: 0.5, v: 0.08 },
  ...partial,
});

/** World delta that moves the handle by `local` in the card's own frame. */
const worldDelta = (local: { x: number; y: number }, rotationDeg: number) =>
  rotateAround(local, { x: 0, y: 0 }, rotationDeg);

describe('handle axes and local deltas', () => {
  it('maps every handle to the edges it moves', () => {
    expect(handleAxes('nw')).toEqual({ ax: -1, ay: -1 });
    expect(handleAxes('n')).toEqual({ ax: 0, ay: -1 });
    expect(handleAxes('ne')).toEqual({ ax: 1, ay: -1 });
    expect(handleAxes('e')).toEqual({ ax: 1, ay: 0 });
    expect(handleAxes('se')).toEqual({ ax: 1, ay: 1 });
    expect(handleAxes('s')).toEqual({ ax: 0, ay: 1 });
    expect(handleAxes('sw')).toEqual({ ax: -1, ay: 1 });
    expect(handleAxes('w')).toEqual({ ax: -1, ay: 0 });
  });

  it('toLocalDelta inverts the card rotation', () => {
    for (const deg of [0, 37, -90, 179.5]) {
      const local = { x: 13, y: -7 };
      closeVec(toLocalDelta(worldDelta(local, deg), deg), local);
    }
  });
});

describe('resizeFromHandle at rotation 0', () => {
  const f = frame({ rotationDeg: 0 });
  it.each<[ResizeHandle, { x: number; y: number; width: number; height: number }]>([
    ['se', { x: 100, y: 50, width: 270, height: 180 }],
    ['e', { x: 100, y: 50, width: 270, height: 160 }],
    ['s', { x: 100, y: 50, width: 240, height: 180 }],
    ['nw', { x: 130, y: 70, width: 210, height: 140 }],
    ['n', { x: 100, y: 70, width: 240, height: 140 }],
    ['w', { x: 130, y: 50, width: 210, height: 160 }],
    ['ne', { x: 100, y: 70, width: 270, height: 140 }],
    ['sw', { x: 130, y: 50, width: 210, height: 180 }],
  ])('%s handle with delta (30, 20)', (handle, expected) => {
    const r = resizeFromHandle(f, handle, { x: 30, y: 20 });
    close(r.x, expected.x);
    close(r.y, expected.y);
    close(r.width, expected.width);
    close(r.height, expected.height);
  });
});

describe('opposite edge stays fixed for every handle and rotation', () => {
  const rotations = [0, 37, -90, 179, -179.5];
  const anchors = [{ u: 0.5, v: 0.08 }, { u: 0.2, v: 0.85 }, { u: 0, v: 1 }];
  const deltas = [{ x: 45, y: 25 }, { x: -60, y: -35 }, { x: 12.5, y: -80 }];

  for (const rotationDeg of rotations) {
    for (const anchor of anchors) {
      it(`rotation ${rotationDeg}, anchor (${anchor.u}, ${anchor.v})`, () => {
        const start = frame({ rotationDeg, anchor });
        for (const handle of RESIZE_HANDLES) {
          for (const local of deltas) {
            const r = resizeFromHandle(start, handle, worldDelta(local, rotationDeg));
            const next = { ...start, ...r };
            // The fixed point of the new card is where it was.
            closeVec(fixedPointWorld(next, handle), fixedPointWorld(start, handle));
            // For edges, the far corner of the opposite edge is fixed too.
            const { ax, ay } = handleAxes(handle);
            if (ax === 0) closeVec(cardPointWorld(next, 1, ay === 1 ? 0 : 1), cardPointWorld(start, 1, ay === 1 ? 0 : 1));
            if (ay === 0) closeVec(cardPointWorld(next, ax === 1 ? 0 : 1, 1), cardPointWorld(start, ax === 1 ? 0 : 1, 1));
            // Size follows the local delta along the moved axes only.
            close(r.width, ax === 0 ? start.width : start.width + ax * local.x);
            close(r.height, ay === 0 ? start.height : start.height + ay * local.y);
          }
        }
      });
    }
  }

  it('the dragged corner follows the pointer when nothing clamps', () => {
    for (const rotationDeg of [0, 37, -90, 180 - 0.25]) {
      const start = frame({ rotationDeg, anchor: { u: 0.3, v: 0.6 } });
      const delta = worldDelta({ x: 50, y: 40 }, rotationDeg);
      const r = resizeFromHandle(start, 'se', delta);
      const before = cardPointWorld(start, 1, 1);
      const after = cardPointWorld({ ...start, ...r }, 1, 1);
      closeVec(after, { x: before.x + delta.x, y: before.y + delta.y });
    }
  });
});

describe('clamping', () => {
  it('clamps width and height to the dimension limits and keeps the fixed point', () => {
    for (const rotationDeg of [0, 37, -90]) {
      const start = frame({ rotationDeg });
      for (const handle of RESIZE_HANDLES) {
        const { ax, ay } = handleAxes(handle);
        // Shrink far past the minimum.
        const shrink = resizeFromHandle(start, handle, worldDelta({ x: -ax * 1000, y: -ay * 1000 }, rotationDeg));
        if (ax !== 0) expect(shrink.width).toBe(LIMITS.minDimension);
        if (ay !== 0) expect(shrink.height).toBe(LIMITS.minDimension);
        closeVec(fixedPointWorld({ ...start, ...shrink }, handle), fixedPointWorld(start, handle));
        // Grow far past the maximum.
        const grow = resizeFromHandle(start, handle, worldDelta({ x: ax * 5000, y: ay * 5000 }, rotationDeg));
        if (ax !== 0) expect(grow.width).toBe(LIMITS.maxDimension);
        if (ay !== 0) expect(grow.height).toBe(LIMITS.maxDimension);
        closeVec(fixedPointWorld({ ...start, ...grow }, handle), fixedPointWorld(start, handle));
      }
    }
  });

  it('clamps coordinates to the world limit', () => {
    const start = frame({ x: -LIMITS.coordinate, y: -LIMITS.coordinate });
    const r = resizeFromHandle(start, 'nw', { x: -100, y: -100 });
    expect(r.x).toBe(-LIMITS.coordinate);
    expect(r.y).toBe(-LIMITS.coordinate);
    expect(r.width).toBe(340);
  });

  it('returns the exact start geometry when the size does not change', () => {
    const start = frame({ rotationDeg: 37, anchor: { u: 0.3, v: 0.7 } });
    expect(resizeFromHandle(start, 'se', { x: 0, y: 0 })).toEqual({ x: 100, y: 50, width: 240, height: 160 });
    const atMin = frame({ width: LIMITS.minDimension, height: LIMITS.minDimension, rotationDeg: 37 });
    expect(resizeFromHandle(atMin, 'nw', { x: 500, y: 500 })).toEqual({
      x: 100, y: 50, width: LIMITS.minDimension, height: LIMITS.minDimension,
    });
  });
});

describe('handleCursor', () => {
  it('matches the unrotated handle directions', () => {
    expect(handleCursor('e', 0)).toBe('ew-resize');
    expect(handleCursor('w', 0)).toBe('ew-resize');
    expect(handleCursor('n', 0)).toBe('ns-resize');
    expect(handleCursor('s', 0)).toBe('ns-resize');
    expect(handleCursor('se', 0)).toBe('nwse-resize');
    expect(handleCursor('nw', 0)).toBe('nwse-resize');
    expect(handleCursor('ne', 0)).toBe('nesw-resize');
    expect(handleCursor('sw', 0)).toBe('nesw-resize');
  });

  it('follows the rotation', () => {
    expect(handleCursor('e', 90)).toBe('ns-resize');
    expect(handleCursor('e', -90)).toBe('ns-resize');
    expect(handleCursor('e', 45)).toBe('nwse-resize');
    expect(handleCursor('se', 45)).toBe('ns-resize');
    expect(handleCursor('se', 180)).toBe('nwse-resize');
    expect(handleCursor('n', 37)).toBe('nesw-resize');
    expect(handleCursor('e', 10)).toBe('ew-resize');
  });
});
