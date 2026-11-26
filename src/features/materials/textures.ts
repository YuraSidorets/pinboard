/**
 * Procedural material textures.
 *
 * Every texture is a small SVG tile with an `feTurbulence` filter, built as a data URL at
 * runtime. Nothing is fetched and no raster asset is bundled. See PROVENANCE.md.
 *
 * Each noise layer draws one solid color whose alpha follows the noise, so a stack of layers
 * over the base tint produces several related tones. Layer colors are derived from the user
 * tint, which keeps the material recognizable for any tint.
 */
import { isHexColor, makeDefaultAppearance } from '@/core';
import type { HexColor, Material, Vec2 } from '@/core';

type Rgb = readonly [number, number, number];

function parseHex(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;
}

/** Linear mix of two `#RRGGBB` colors in sRGB. `t = 0` returns `a`, `t = 1` returns `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  const k = Math.min(1, Math.max(0, t));
  return toHex([ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k]);
}

/** Return a valid tint for the material, falling back to the default surface color. */
export function safeTint(material: Material, tint: string): HexColor {
  return isHexColor(tint) ? tint : makeDefaultAppearance().surfaceColors[material];
}

export interface NoiseTileSpec {
  /** Tile edge in SVG user units (equals world px at LOD 1). */
  size: number;
  /** Approximate base frequency in cycles per unit; snapped so the tile stitches seamlessly. */
  frequency: number;
  octaves: number;
  seed: number;
  type: 'fractalNoise' | 'turbulence';
  /** `#RRGGBB` color painted where the noise is strong. */
  color: string;
  /** alpha = clamp(gain * noise + bias) * opacity, where noise is in [0, 1]. */
  gain: number;
  bias: number;
  opacity: number;
}

const fmt = (n: number) => String(Math.round(n * 10000) / 10000);

/** Snap a frequency so that `frequency * size` is a whole number of cycles per tile. */
export function stitchFrequency(frequency: number, size: number): number {
  return Math.max(1, Math.round(frequency * size)) / size;
}

/** Build the SVG source of one seamless noise tile. */
export function noiseTileSvg(spec: NoiseTileSpec): string {
  const [r, g, b] = parseHex(spec.color);
  const s = fmt(spec.size);
  const f = fmt(stitchFrequency(spec.frequency, spec.size));
  const matrix = `0 0 0 0 ${fmt(r / 255)} 0 0 0 0 ${fmt(g / 255)} 0 0 0 0 ${fmt(b / 255)} ${fmt(spec.gain)} 0 0 0 ${fmt(spec.bias)}`;
  return (
    `<svg xmlns='http://www.w3.org/2000/svg' width='${s}' height='${s}' viewBox='0 0 ${s} ${s}'>` +
    `<filter id='n' x='0' y='0' width='${s}' height='${s}' filterUnits='userSpaceOnUse' color-interpolation-filters='sRGB'>` +
    `<feTurbulence type='${spec.type}' baseFrequency='${f}' numOctaves='${spec.octaves}' seed='${spec.seed}' stitchTiles='stitch'/>` +
    `<feColorMatrix type='matrix' values='${matrix}'/>` +
    `<feComponentTransfer><feFuncA type='linear' slope='${fmt(spec.opacity)}'/></feComponentTransfer>` +
    `</filter><rect width='${s}' height='${s}' filter='url(#n)'/></svg>`
  );
}

/** CSS `url(...)` value for an SVG string, as an inline data URL. */
export function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A texture layer that is fixed in world space and follows the camera. */
export interface WorldLayer {
  anchor: 'world';
  image: string;
  /** Tile edge in world px at LOD 1. */
  worldTile: number;
  /** Phase shift of this layer's grid in world px. */
  worldOffset: Vec2;
}

/** A layer fixed to the viewport, for light falloff and reflections from the room light. */
export interface ScreenLayer {
  anchor: 'screen';
  image: string;
}

export type SurfaceLayer = WorldLayer | ScreenLayer;

function noiseLayer(spec: NoiseTileSpec, worldOffset: Vec2): WorldLayer {
  return { anchor: 'world', image: svgUrl(noiseTileSvg(spec)), worldTile: spec.size, worldOffset };
}

/*
 * Tile sizes are deliberately different and roughly coprime (89, 113, 131, 157, 389 ...),
 * so the combined pattern repeats only after a very long distance and no single tile edge
 * stands out.
 */

function corkLayers(tint: string): SurfaceLayer[] {
  const dark = mixHex(tint, '#1e0f05', 0.62);
  const shade = mixHex(tint, '#5a3214', 0.45);
  const light = mixHex(tint, '#fff0d2', 0.5);
  const grain = mixHex(tint, '#2a160a', 0.55);
  return [
    // Top-left room light: brighter upper left, slightly darker lower right.
    {
      anchor: 'screen',
      image:
        'linear-gradient(135deg, rgba(255, 244, 222, 0.13) 0%, rgba(255, 244, 222, 0) 40%, rgba(40, 20, 6, 0) 62%, rgba(40, 20, 6, 0.16) 100%)',
    },
    // Small dark pores between granules.
    noiseLayer(
      { size: 131, frequency: 0.34, octaves: 2, seed: 7, type: 'fractalNoise', color: dark, gain: 11, bias: -6.6, opacity: 0.6 },
      { x: 17, y: 53 },
    ),
    // Light granule tops catching the light.
    noiseLayer(
      { size: 157, frequency: 0.3, octaves: 2, seed: 23, type: 'fractalNoise', color: light, gain: 9, bias: -5.2, opacity: 0.5 },
      { x: 71, y: 11 },
    ),
    // Fine fibrous grain.
    noiseLayer(
      { size: 89, frequency: 1.05, octaves: 1, seed: 3, type: 'fractalNoise', color: grain, gain: 4, bias: -1.7, opacity: 0.32 },
      { x: 0, y: 0 },
    ),
    // Mid-tone granules: a warmer, darker variant of the tint.
    noiseLayer(
      { size: 113, frequency: 0.24, octaves: 3, seed: 41, type: 'fractalNoise', color: shade, gain: 6, bias: -2.9, opacity: 0.42 },
      { x: 37, y: 89 },
    ),
    // Broad low-contrast mottling, so large areas do not look flat.
    noiseLayer(
      { size: 389, frequency: 0.013, octaves: 3, seed: 59, type: 'fractalNoise', color: shade, gain: 3.2, bias: -1.3, opacity: 0.3 },
      { x: 211, y: 97 },
    ),
  ];
}

function magneticLayers(tint: string): SurfaceLayer[] {
  const dark = mixHex(tint, '#0c1014', 0.7);
  const peel = mixHex(tint, '#56626b', 0.55);
  return [
    // Broad satin reflection from a light at the upper left. It stays under notes and yarn.
    {
      anchor: 'screen',
      image: 'radial-gradient(120% 90% at 12% -10%, rgba(255, 255, 255, 0.34) 0%, rgba(255, 255, 255, 0.1) 38%, rgba(255, 255, 255, 0) 70%)',
    },
    // Soft diagonal sheen band.
    {
      anchor: 'screen',
      image:
        'linear-gradient(118deg, rgba(255, 255, 255, 0) 34%, rgba(255, 255, 255, 0.1) 47%, rgba(255, 255, 255, 0.03) 55%, rgba(255, 255, 255, 0) 64%)',
    },
    // Light falloff toward the lower right.
    {
      anchor: 'screen',
      image: 'linear-gradient(135deg, rgba(255, 255, 255, 0.04) 0%, rgba(255, 255, 255, 0) 45%, rgba(20, 28, 36, 0.09) 100%)',
    },
    // Fine enamel grain: dark and light specks at very low alpha.
    noiseLayer(
      { size: 97, frequency: 0.9, octaves: 1, seed: 11, type: 'fractalNoise', color: dark, gain: 6, bias: -3.2, opacity: 0.08 },
      { x: 0, y: 0 },
    ),
    noiseLayer(
      { size: 83, frequency: 0.9, octaves: 1, seed: 17, type: 'fractalNoise', color: '#ffffff', gain: 6, bias: -3.2, opacity: 0.13 },
      { x: 29, y: 61 },
    ),
    // Gentle "orange peel" waviness of the enamel coat.
    noiseLayer(
      { size: 211, frequency: 0.03, octaves: 2, seed: 29, type: 'fractalNoise', color: peel, gain: 2.5, bias: -1.1, opacity: 0.05 },
      { x: 101, y: 43 },
    ),
  ];
}

const cache = new Map<string, SurfaceLayer[]>();
const CACHE_LIMIT = 16;

/**
 * Layers for a material and tint, topmost first (CSS background order).
 * Results are cached, so the data URLs are built only once per material and tint.
 */
export function getMaterialLayers(material: Material, tint: string): SurfaceLayer[] {
  const color = safeTint(material, tint);
  const key = `${material}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const layers = material === 'magnetic' ? magneticLayers(color) : corkLayers(color);
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, layers);
  return layers;
}
