import { afterEach, describe, expect, it } from 'vitest';
import {
  isDialogActive,
  isInteractiveTarget,
  isTextEntryTarget,
  isUiOrEditorTarget,
  MAX_WHEEL_DELTA_PX,
  normalizeWheelDelta,
  WHEEL_LINE_PX,
  wheelZoomFactor,
} from './gestures';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('normalizeWheelDelta', () => {
  it('keeps pixel deltas and converts line and page deltas', () => {
    expect(normalizeWheelDelta(53, 0, 700)).toBe(53);
    expect(normalizeWheelDelta(3, 1, 700)).toBe(3 * WHEEL_LINE_PX);
    expect(normalizeWheelDelta(-1, 2, 700)).toBe(-700);
    expect(normalizeWheelDelta(1, 2, 0)).toBe(800);
    expect(normalizeWheelDelta(Number.NaN, 0, 700)).toBe(0);
  });
});

describe('wheelZoomFactor', () => {
  it('zooms out for positive delta and in for negative delta, symmetrically', () => {
    const out = wheelZoomFactor(100, false);
    const inn = wheelZoomFactor(-100, false);
    expect(out).toBeLessThan(1);
    expect(inn).toBeGreaterThan(1);
    expect(out * inn).toBeCloseTo(1, 12);
  });

  it('limits one event and makes pinch more sensitive', () => {
    expect(wheelZoomFactor(10_000, false)).toBe(wheelZoomFactor(MAX_WHEEL_DELTA_PX, false));
    expect(wheelZoomFactor(10, true)).toBeLessThan(wheelZoomFactor(10, false));
  });
});

describe('target routing', () => {
  it('uses closest() for UI, editor and interactive markers', () => {
    document.body.innerHTML = `
      <div data-board-ui><button id="btn"><span id="icon">x</span></button></div>
      <div data-board-interactive id="card"><p id="text">hello</p>
        <textarea data-board-editor id="editor"></textarea></div>
      <div id="blank"></div>`;
    const byId = (id: string) => document.getElementById(id);
    expect(isUiOrEditorTarget(byId('icon'))).toBe(true);
    expect(isUiOrEditorTarget(byId('editor'))).toBe(true);
    expect(isUiOrEditorTarget(byId('text'))).toBe(false);
    expect(isInteractiveTarget(byId('text'))).toBe(true);
    expect(isInteractiveTarget(byId('blank'))).toBe(false);
    expect(isInteractiveTarget(byId('text')?.firstChild ?? null)).toBe(true);
    expect(isUiOrEditorTarget(null)).toBe(false);
  });

  it('detects text entry and dialogs', () => {
    document.body.innerHTML = `<input id="in"><div id="plain"></div>`;
    expect(isTextEntryTarget(document.getElementById('in'))).toBe(true);
    expect(isTextEntryTarget(document.getElementById('plain'))).toBe(false);
    expect(isDialogActive(document.body, document)).toBe(false);
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" aria-modal="true"></div>');
    expect(isDialogActive(document.body, document)).toBe(true);
  });
});
