/**
 * Turns material layers and the camera into the inline style of the surface element.
 */
import type { CSSProperties } from 'react';
import type { Camera } from '@/core';
import { computeTileLayout } from './tiling';
import type { SurfaceLayer } from './textures';

/** Round to 1/1000 CSS px: far below visible movement, keeps style strings short. */
const px = (n: number) => `${Math.round(n * 1000) / 1000}px`;

export interface LayerBackground {
  size: string;
  position: string;
  repeat: 'repeat' | 'no-repeat';
}

/** CSS background size, position and repeat for one layer at the given camera. */
export function layerBackground(layer: SurfaceLayer, camera: Camera): LayerBackground {
  if (layer.anchor === 'screen') return { size: '100% 100%', position: '0px 0px', repeat: 'no-repeat' };
  const t = computeTileLayout(camera, layer.worldTile, { worldOffset: layer.worldOffset });
  return { size: `${px(t.size)} ${px(t.size)}`, position: `${px(t.x)} ${px(t.y)}`, repeat: 'repeat' };
}

/** Static part of the surface style: everything that does not depend on the camera. */
export const SURFACE_BASE_STYLE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  // The surface paints only its own box; this keeps layout and paint work local.
  contain: 'strict',
};

/** Full inline style for the surface: base tint plus all texture layers. */
export function buildSurfaceStyle(layers: readonly SurfaceLayer[], tint: string, camera: Camera): CSSProperties {
  const backgrounds = layers.map((layer) => layerBackground(layer, camera));
  return {
    ...SURFACE_BASE_STYLE,
    backgroundColor: tint,
    backgroundImage: layers.map((l) => l.image).join(', '),
    backgroundSize: backgrounds.map((b) => b.size).join(', '),
    backgroundPosition: backgrounds.map((b) => b.position).join(', '),
    backgroundRepeat: backgrounds.map((b) => b.repeat).join(', '),
  };
}
