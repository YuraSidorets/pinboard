import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeDefaultAppearance, useBoardStore } from '@/core';
import { resetTestStore } from '@/core/testing';
import { MaterialSurface } from './MaterialSurface';
import { computeTileLayout } from './tiling';
import { getMaterialLayers } from './textures';
import type { WorldLayer } from './textures';

const defaults = makeDefaultAppearance().surfaceColors;
const actions = () => useBoardStore.getState().actions;
const surface = () => screen.getByTestId('material-surface');

describe('MaterialSurface', () => {
  beforeEach(() => {
    resetTestStore();
  });

  it('renders a decorative, non-interactive cork surface by default', () => {
    render(<MaterialSurface />);
    const el = surface();
    expect(el).toHaveAttribute('data-material', 'cork');
    expect(el).toHaveAttribute('data-tint', defaults.cork);
    expect(el).toHaveAttribute('aria-hidden', 'true');
    expect(el.style.pointerEvents).toBe('none');
    expect(el.style.position).toBe('absolute');
    expect(el.childElementCount).toBe(0);
  });

  it('switches material and keeps each material tint', () => {
    render(<MaterialSurface />);
    act(() => {
      expect(actions().setSurfaceColor('cork', '#8A5A2B').ok).toBe(true);
    });
    expect(surface()).toHaveAttribute('data-tint', '#8A5A2B');

    act(() => {
      expect(actions().updateAppearance({ material: 'magnetic' }).ok).toBe(true);
    });
    expect(surface()).toHaveAttribute('data-material', 'magnetic');
    expect(surface()).toHaveAttribute('data-tint', defaults.magnetic);

    act(() => {
      expect(actions().setSurfaceColor('magnetic', '#336699').ok).toBe(true);
    });
    expect(surface()).toHaveAttribute('data-tint', '#336699');

    act(() => {
      expect(actions().updateAppearance({ material: 'cork' }).ok).toBe(true);
    });
    expect(surface()).toHaveAttribute('data-material', 'cork');
    expect(surface()).toHaveAttribute('data-tint', '#8A5A2B');
  });

  it('updates the texture offset when the camera moves, including negative translations', () => {
    render(<MaterialSurface />);
    const layers = getMaterialLayers('cork', defaults.cork);
    const firstWorld = layers.findIndex((l) => l.anchor === 'world');
    const layer = layers[firstWorld] as WorldLayer;

    act(() => actions().setCamera({ x: -12345.5, y: -678, zoom: 2 }));
    // Read the value React would set, then compare with what the element carries.
    const t = computeTileLayout({ x: -12345.5, y: -678, zoom: 2 }, layer.worldTile, { worldOffset: layer.worldOffset });
    const expected = `${Math.round(t.x * 1000) / 1000}px ${Math.round(t.y * 1000) / 1000}px`;
    const positions = surface().style.backgroundPosition;
    expect(positions.split(',').map((p) => p.trim())[firstWorld]).toBe(expected);
  });
});
