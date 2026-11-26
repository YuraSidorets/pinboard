/**
 * Pure tile geometry for world-anchored surface textures.
 *
 * The camera maps world to viewport-local CSS px as `screen = world * zoom + camera.{x,y}`
 * (contract §6). A texture tile of `worldTile` world px therefore covers `worldTile * zoom`
 * screen px, and its grid starts at the screen position of the world origin. CSS only needs
 * that origin modulo the tile size, which keeps the numbers small and stable for very large
 * or negative translations.
 */
import { clampZoom } from '@/core';
import type { Camera, Vec2 } from '@/core';

/** Smallest on-screen tile size (CSS px) before the texture switches to a coarser level. */
export const MIN_SCREEN_TILE = 48;
/** Largest on-screen tile size (CSS px) before the texture switches to a finer level. */
export const MAX_SCREEN_TILE = 1024;

/**
 * Modulo with a result in [0, period). Works for negative values, unlike `%`.
 * Returns 0 for a non-finite value or a period that is not a positive finite number.
 */
export function positiveModulo(value: number, period: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(period) || period <= 0) return 0;
  let r = value % period;
  if (r < 0) r += period;
  // `r + period` can round up to exactly `period` for tiny negative remainders.
  if (r >= period) r = 0;
  // Normalize -0 to 0.
  return r === 0 ? 0 : r;
}

export interface TileOptions {
  /** World-space phase shift of the tile grid, so layers do not share one origin. */
  worldOffset?: Vec2;
  /** Minimum on-screen tile size in CSS px. Default `MIN_SCREEN_TILE`. */
  minScreenTile?: number;
  /** Maximum on-screen tile size in CSS px. Default `MAX_SCREEN_TILE`. */
  maxScreenTile?: number;
}

export interface TileLayout {
  /** On-screen tile edge length in CSS px (used for `background-size`). */
  size: number;
  /** Background offset in [0, size) CSS px (used for `background-position`). */
  x: number;
  y: number;
  /**
   * Power-of-two level-of-detail factor applied to the world tile.
   * 1 at normal zoom; >1 when zoomed far out; <1 when zoomed far in.
   */
  lod: number;
}

/**
 * Compute the CSS `background-size` and `background-position` of a world-anchored tile.
 *
 * Level of detail: when the tile would be smaller than `minScreenTile` (far zoomed out) the
 * world tile doubles; when it would be larger than `maxScreenTile` (far zoomed in) it halves.
 * Because the factor is a power of two, the coarser grid lines stay on the finer grid lines,
 * so panning never makes the texture swim. Only crossing a level threshold while zooming
 * changes the texture scale.
 */
export function computeTileLayout(camera: Camera, worldTile: number, options: TileOptions = {}): TileLayout {
  const zoom = clampZoom(camera.zoom);
  const tile = Number.isFinite(worldTile) && worldTile > 0 ? worldTile : 1;
  const minScreen = options.minScreenTile ?? MIN_SCREEN_TILE;
  const maxScreen = Math.max(options.maxScreenTile ?? MAX_SCREEN_TILE, minScreen * 2);

  let lod = 1;
  for (let i = 0; i < 32 && tile * zoom * lod < minScreen; i++) lod *= 2;
  for (let i = 0; i < 32 && tile * zoom * lod > maxScreen; i++) lod /= 2;

  const size = tile * lod * zoom;
  const offset = options.worldOffset ?? { x: 0, y: 0 };
  const originX = (Number.isFinite(camera.x) ? camera.x : 0) + offset.x * zoom;
  const originY = (Number.isFinite(camera.y) ? camera.y : 0) + offset.y * zoom;
  return { size, x: positiveModulo(originX, size), y: positiveModulo(originY, size), lod };
}
