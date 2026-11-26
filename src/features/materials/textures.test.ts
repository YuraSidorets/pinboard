import { describe, expect, it } from 'vitest';
import { makeDefaultAppearance } from '@/core';
import { buildSurfaceStyle, layerBackground } from './surfaceStyle';
import { getMaterialLayers, mixHex, noiseTileSvg, safeTint, stitchFrequency, svgUrl } from './textures';
import type { NoiseTileSpec, WorldLayer } from './textures';

const defaults = makeDefaultAppearance().surfaceColors;

const spec: NoiseTileSpec = {
  size: 131,
  frequency: 0.34,
  octaves: 2,
  seed: 7,
  type: 'fractalNoise',
  color: '#804020',
  gain: 11,
  bias: -6.6,
  opacity: 0.6,
};

describe('color helpers', () => {
  it('mixes hex colors linearly', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#102030', 0.7)).toBe('#102030');
  });

  it('falls back to the default surface color for an invalid tint', () => {
    expect(safeTint('cork', 'brown')).toBe(defaults.cork);
    expect(safeTint('magnetic', '#12345')).toBe(defaults.magnetic);
    expect(safeTint('cork', '#336699')).toBe('#336699');
  });
});

describe('noise tiles', () => {
  it('builds a seamless, self-contained SVG tile', () => {
    const svg = noiseTileSvg(spec);
    expect(svg).toContain("stitchTiles='stitch'");
    expect(svg).toContain("width='131'");
    expect(svg).not.toMatch(/href|<image|<script/i);
    // 0.34 * 131 = 44.54 -> 45 whole cycles per tile.
    expect(stitchFrequency(0.34, 131) * 131).toBeCloseTo(45, 9);
    expect(svg).toContain(`baseFrequency='${Math.round((45 / 131) * 10000) / 10000}'`);
  });

  it('encodes tiles as local data URLs', () => {
    const url = svgUrl(noiseTileSvg(spec));
    expect(url.startsWith('url("data:image/svg+xml,')).toBe(true);
    expect(url.endsWith('")')).toBe(true);
    // No raw double quote inside the URL, so the CSS string cannot break.
    expect(url.slice(5, -2)).not.toContain('"');
  });
});

describe('material layers', () => {
  it('returns world-anchored texture layers for both materials', () => {
    for (const material of ['cork', 'magnetic'] as const) {
      const layers = getMaterialLayers(material, defaults[material]);
      const world = layers.filter((l): l is WorldLayer => l.anchor === 'world');
      expect(world.length).toBeGreaterThanOrEqual(3);
      // Different tile periods avoid an obvious shared repeat.
      expect(new Set(world.map((l) => l.worldTile)).size).toBe(world.length);
    }
  });

  it('uses only local procedural images, each small', () => {
    for (const material of ['cork', 'magnetic'] as const) {
      for (const layer of getMaterialLayers(material, '#4A7A9C')) {
        expect(layer.image).toMatch(/^(url\("data:image\/svg\+xml,|linear-gradient\(|radial-gradient\()/);
        expect(layer.image).not.toMatch(/https?:/);
        expect(layer.image.length).toBeLessThan(4096);
      }
    }
  });

  it('derives layer colors from the tint and caches per material and tint', () => {
    const a = getMaterialLayers('cork', '#B68A56');
    expect(getMaterialLayers('cork', '#B68A56')).toBe(a);
    const b = getMaterialLayers('cork', '#5A7A9C');
    expect(b).not.toBe(a);
    expect(b.map((l) => l.image)).not.toEqual(a.map((l) => l.image));
    expect(getMaterialLayers('magnetic', '#B68A56')).not.toBe(a);
  });

  it('gives cork and magnetic visibly different layer stacks', () => {
    const cork = getMaterialLayers('cork', '#B68A56').map((l) => l.image);
    const magnetic = getMaterialLayers('magnetic', '#B68A56').map((l) => l.image);
    expect(cork).not.toEqual(magnetic);
    // Magnetic has a broad reflection; cork has no radial highlight.
    expect(magnetic.some((i) => i.startsWith('radial-gradient('))).toBe(true);
    expect(cork.some((i) => i.startsWith('radial-gradient('))).toBe(false);
  });
});

describe('surface style', () => {
  it('fills the layer, ignores pointer events and paints the tint', () => {
    const layers = getMaterialLayers('cork', '#B68A56');
    const style = buildSurfaceStyle(layers, '#B68A56', { x: 0, y: 0, zoom: 1 });
    expect(style.position).toBe('absolute');
    expect(style.inset).toBe(0);
    expect(style.pointerEvents).toBe('none');
    expect(style.backgroundColor).toBe('#B68A56');
    expect(String(style.backgroundRepeat).split(', ')).toHaveLength(layers.length);
    expect(String(style.backgroundSize).split(', ')).toHaveLength(layers.length);
    expect(String(style.backgroundPosition).split(', ')).toHaveLength(layers.length);
    expect(style.transition).toBeUndefined();
    expect(style.animation).toBeUndefined();
  });

  it('positions world layers from the camera with a stable negative modulo', () => {
    const layer: WorldLayer = { anchor: 'world', image: 'none', worldTile: 100, worldOffset: { x: 0, y: 0 } };
    expect(layerBackground(layer, { x: -37, y: -1234, zoom: 1 })).toEqual({
      size: '100px 100px',
      position: '63px 66px',
      repeat: 'repeat',
    });
    expect(layerBackground(layer, { x: -37, y: 0, zoom: 2 }).size).toBe('200px 200px');
    expect(layerBackground(layer, { x: -37, y: 0, zoom: 2 }).position).toBe('163px 0px');
  });

  it('keeps screen layers fixed to the viewport', () => {
    const screen = { anchor: 'screen' as const, image: 'linear-gradient(red, blue)' };
    expect(layerBackground(screen, { x: -500, y: 300, zoom: 3 })).toEqual({
      size: '100% 100%',
      position: '0px 0px',
      repeat: 'no-repeat',
    });
  });
});
