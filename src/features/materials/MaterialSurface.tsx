/**
 * FOUNDATION STUB. Owned by agent 04 (feature/materials), who replaces it.
 * Flat surface tint only; no texture.
 */
import { useBoardStore } from '@/core';

export function MaterialSurface() {
  const color = useBoardStore((s) => s.document.appearance.surfaceColors[s.document.appearance.material]);
  return <div data-stub="materials" style={{ position: 'absolute', inset: 0, background: color }} />;
}
