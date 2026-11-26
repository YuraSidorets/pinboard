/**
 * Board surface (contract §9): fills its untransformed screen layer and paints a
 * world-aligned cork or magnetic-whiteboard texture tinted by the per-material color.
 *
 * The element takes no pointer events; the Viewport owns gestures on the empty surface.
 * No animation or transition runs: a camera or material change only rewrites a few
 * background properties, and texture images are cached per material and tint.
 */
import { useMemo } from 'react';
import { useBoardStore } from '@/core';
import { buildSurfaceStyle } from './surfaceStyle';
import { getMaterialLayers, safeTint } from './textures';

export function MaterialSurface() {
  const material = useBoardStore((s) => s.document.appearance.material);
  const rawTint = useBoardStore((s) => s.document.appearance.surfaceColors[s.document.appearance.material]);
  const camera = useBoardStore((s) => s.ui.camera);

  const tint = safeTint(material, rawTint);
  const layers = useMemo(() => getMaterialLayers(material, tint), [material, tint]);
  const style = useMemo(() => buildSurfaceStyle(layers, tint, camera), [layers, tint, camera]);

  return <div data-testid="material-surface" data-material={material} data-tint={tint} aria-hidden="true" style={style} />;
}
