import { describe, expect, it } from 'vitest';
import { normalizeHexInput, parseNumberInput } from './fields';
import {
  formatZoom,
  getChromeInsets,
  NARROW_WIDTH,
  PANEL_INSET,
  SIDE_INSET,
  steppedZoom,
  usableCenterClient,
  zoomAroundUsableCenter,
} from './viewportMath';

const rect = { left: 40, top: 30, width: 1000, height: 700 };

describe('viewport math', () => {
  it('widens the right inset only when a panel is open on a wide viewport', () => {
    expect(getChromeInsets(rect, false).right).toBe(SIDE_INSET);
    expect(getChromeInsets(rect, true).right).toBe(PANEL_INSET);
    expect(getChromeInsets({ ...rect, width: NARROW_WIDTH - 1 }, true).right).toBe(SIDE_INSET);
  });

  it('falls back to the rect center when the usable area is empty', () => {
    const tiny = { left: 10, top: 20, width: 30, height: 40 };
    expect(usableCenterClient(tiny, getChromeInsets(tiny, false))).toEqual({ x: 25, y: 40 });
  });

  it('steps zoom, snaps through 100% and clamps', () => {
    expect(steppedZoom(1, 1)).toBe(1.25);
    expect(steppedZoom(0.9, 1)).toBe(1);
    expect(steppedZoom(1.1, -1)).toBe(1);
    expect(steppedZoom(4, 1)).toBe(4);
    expect(steppedZoom(0.1, -1)).toBe(0.1);
  });

  it('keeps the world point under the usable center fixed', () => {
    const insets = getChromeInsets(rect, true);
    const camera = { x: 120, y: -40, zoom: 0.8 };
    const c = usableCenterClient(rect, insets);
    const world = (cam: typeof camera) => ({
      x: (c.x - rect.left - cam.x) / cam.zoom,
      y: (c.y - rect.top - cam.y) / cam.zoom,
    });
    const next = zoomAroundUsableCenter(camera, rect, insets, 2);
    expect(next.zoom).toBe(2);
    expect(world(next).x).toBeCloseTo(world(camera).x, 9);
    expect(world(next).y).toBeCloseTo(world(camera).y, 9);
  });

  it('formats zoom as a percentage', () => {
    expect(formatZoom(1.254)).toBe('125%');
    expect(formatZoom(0.1)).toBe('10%');
  });
});

describe('input parsing', () => {
  it('parses finite decimal numbers only', () => {
    expect(parseNumberInput(' 12.5 ')).toBe(12.5);
    expect(parseNumberInput('-3')).toBe(-3);
    expect(parseNumberInput('0,75')).toBe(0.75);
    expect(parseNumberInput('.5')).toBe(0.5);
    for (const bad of ['', 'abc', '1e400', 'Infinity', 'NaN', '12px', '1..2', '-']) {
      expect(parseNumberInput(bad)).toBeNull();
    }
  });

  it('normalizes six-digit hex colors', () => {
    expect(normalizeHexInput('a1b2c3')).toBe('#A1B2C3');
    expect(normalizeHexInput(' #ffeedd ')).toBe('#FFEEDD');
    for (const bad of ['#abc', 'red', '#12345g', 'url(x)', '#1234567']) {
      expect(normalizeHexInput(bad)).toBeNull();
    }
  });
});
