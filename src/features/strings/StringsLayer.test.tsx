import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getPinWorld,
  getStringCurve,
  makeEmptyBoard,
  MAX_SAG,
  stringPathData,
  useBoardStore,
} from '@/core';
import type { BoardDocument, Camera, Vec2 } from '@/core';
import {
  makeTestBoard,
  makeTestConnection,
  makeTestTextNote,
  resetTestStore,
  TestViewport,
} from '@/core/testing';
import { StringsLayer } from './StringsLayer';
import { getHitWidth } from './string-geometry';

const actions = () => useBoardStore.getState().actions;

function renderLayer(doc: BoardDocument = makeTestBoard(), camera?: Camera) {
  resetTestStore(doc, camera);
  return render(
    <TestViewport>
      <StringsLayer />
    </TestViewport>,
  );
}

function coreOf(id: string): SVGPathElement {
  const el = document.querySelector(`[data-connection-id="${id}"] .pb-string__core`);
  if (!el) throw new Error(`no core path for ${id}`);
  return el as SVGPathElement;
}

function hitOf(id: string): SVGPathElement {
  return screen.getByTestId(`string-hit-${id}`) as unknown as SVGPathElement;
}

function expectedPath(from: Vec2, to: Vec2, slack: number): string {
  return stringPathData(getStringCurve(from, to, slack));
}

/** Parse "M x y Q cx cy x y" into numbers. */
function parsePath(d: string): number[] {
  return d
    .replace(/[MQ]/g, ' ')
    .trim()
    .split(/\s+/)
    .map(Number);
}

describe('StringsLayer structure', () => {
  beforeEach(() => resetTestStore());

  it('renders one pointer-transparent SVG with the camera on a group', () => {
    renderLayer(makeTestBoard(), { x: 15, y: -20, zoom: 2 });
    const svgs = document.querySelectorAll('svg');
    expect(svgs).toHaveLength(1);
    const svg = screen.getByTestId('strings-layer');
    expect(svg.style.pointerEvents).toBe('none');
    expect(svg.getAttribute('data-board-interactive')).toBeNull();
    expect(screen.getByTestId('strings-world').getAttribute('transform')).toBe('translate(15 -20) scale(2)');

    act(() => actions().setCamera({ x: -300, y: 40, zoom: 0.5 }));
    expect(screen.getByTestId('strings-world').getAttribute('transform')).toBe('translate(-300 40) scale(0.5)');
  });

  it('renders nothing for a board without links', () => {
    renderLayer(makeEmptyBoard());
    expect(document.querySelectorAll('path')).toHaveLength(0);
  });

  it('keeps the persisted color and width on the core stroke', () => {
    const doc = makeTestBoard();
    doc.connections = [makeTestConnection('a', 'b', { id: 'ab', color: '#123ABC', width: 3.5 })];
    renderLayer(doc);
    expect(coreOf('ab').getAttribute('stroke')).toBe('#123ABC');
    expect(coreOf('ab').getAttribute('stroke-width')).toBe('3.5');
  });
});

describe('StringsLayer geometry', () => {
  beforeEach(() => resetTestStore());

  it('starts and ends exactly at both fastener centers', () => {
    renderLayer();
    const { notes } = useBoardStore.getState().document;
    const a = getPinWorld(notes[0]!);
    const b = getPinWorld(notes[1]!);
    expect(a).toEqual({ x: 120, y: 12.8 });
    expect(b).toEqual({ x: 520, y: 212.8 });
    const d = coreOf('ab').getAttribute('d')!;
    expect(d).toBe(expectedPath(a, b, 0.25));
    const nums = parsePath(d);
    expect([nums[0], nums[1]]).toEqual([120, 12.8]);
    expect([nums[4], nums[5]]).toEqual([520, 212.8]);
    // Every visual layer and the hit stroke share the same path.
    const all = document.querySelectorAll('[data-connection-id="ab"] path');
    expect(all.length).toBeGreaterThanOrEqual(3);
    for (const p of all) expect(p.getAttribute('d')).toBe(d);
  });

  it('draws a straight line for zero slack and caps sag at full slack', () => {
    const a = makeTestTextNote({ id: 'a', x: 0, y: 0 });
    const b = makeTestTextNote({ id: 'b', x: 2000, y: 0 });
    const c = makeTestTextNote({ id: 'c', x: 100, y: 300 });
    const doc: BoardDocument = {
      ...makeEmptyBoard(),
      notes: [a, b, c],
      connections: [
        makeTestConnection('a', 'b', { id: 'straight', slack: 0 }),
        makeTestConnection('a', 'c', { id: 'short', slack: 1 }),
        makeTestConnection('b', 'c', { id: 'long', slack: 1 }),
      ],
    };
    renderLayer(doc);

    const s = parsePath(coreOf('straight').getAttribute('d')!);
    expect(s[2]).toBe((s[0]! + s[4]!) / 2);
    expect(s[3]).toBe((s[1]! + s[5]!) / 2);

    const short = parsePath(coreOf('short').getAttribute('d')!);
    const dShort = Math.hypot(short[4]! - short[0]!, short[5]! - short[1]!);
    expect(short[3]! - (short[1]! + short[5]!) / 2).toBeCloseTo(2 * 0.22 * dShort, 9);

    const long = parsePath(coreOf('long').getAttribute('d')!);
    expect(long[3]! - (long[1]! + long[5]!) / 2).toBeCloseTo(2 * MAX_SAG, 9);
  });

  it('handles negative coordinates', () => {
    const a = makeTestTextNote({ id: 'a', x: -900, y: -500 });
    const b = makeTestTextNote({ id: 'b', x: -100, y: -2000 });
    renderLayer({ ...makeEmptyBoard(), notes: [a, b], connections: [makeTestConnection('a', 'b', { id: 'ab' })] });
    expect(coreOf('ab').getAttribute('d')).toBe(expectedPath(getPinWorld(a), getPinWorld(b), 0.25));
    expect(coreOf('ab').getAttribute('d')).toContain('M -780 -487.2');
  });

  it('follows inspector resize and keeps the pin on rotation', () => {
    renderLayer();
    act(() => {
      expect(actions().updateNote('a', { width: 400, height: 300 }).ok).toBe(true);
    });
    const a = useBoardStore.getState().document.notes.find((n) => n.id === 'a')!;
    expect(getPinWorld(a)).toEqual({ x: 200, y: 24 });
    expect(parsePath(coreOf('ab').getAttribute('d')!).slice(0, 2)).toEqual([200, 24]);

    const before = coreOf('ab').getAttribute('d');
    act(() => {
      expect(actions().updateNote('a', { rotationDeg: 37 }).ok).toBe(true);
    });
    expect(coreOf('ab').getAttribute('d')).toBe(before);
  });

  it('follows the live drag preview, then the committed position', () => {
    renderLayer();
    act(() => actions().setDragPreview({ noteId: 'b', x: -50, y: 600 }));
    const b = useBoardStore.getState().document.notes.find((n) => n.id === 'b')!;
    const previewPin = getPinWorld({ ...b, x: -50, y: 600 });
    expect(parsePath(coreOf('ab').getAttribute('d')!).slice(4)).toEqual([previewPin.x, previewPin.y]);

    act(() => {
      expect(actions().commitDrag().ok).toBe(true);
    });
    expect(parsePath(coreOf('ab').getAttribute('d')!).slice(4)).toEqual([previewPin.x, previewPin.y]);

    act(() => actions().setDragPreview({ noteId: 'b', x: 10, y: 10 }));
    act(() => actions().cancelInteraction());
    expect(parsePath(coreOf('ab').getAttribute('d')!).slice(4)).toEqual([previewPin.x, previewPin.y]);
  });

  it('skips links whose notes cannot be resolved instead of drawing invalid paths', () => {
    const doc = makeTestBoard();
    doc.connections.push(makeTestConnection('a', 'missing', { id: 'dangling' }));
    renderLayer(doc);
    expect(document.querySelector('[data-connection-id="dangling"]')).toBeNull();
    for (const p of document.querySelectorAll('path')) expect(p.getAttribute('d')).not.toMatch(/NaN|undefined/);
  });
});

describe('StringsLayer hit testing and selection', () => {
  beforeEach(() => resetTestStore());

  it('uses a hit stroke of at least 12 CSS px', () => {
    expect(getHitWidth(1.5, 1)).toBe(12);
    expect(getHitWidth(1.5, 0.5)).toBe(24);
    expect(getHitWidth(1.5, 4)).toBe(3);
    expect(getHitWidth(4, 4)).toBe(4);

    renderLayer(makeTestBoard(), { x: 0, y: 0, zoom: 0.25 });
    expect(hitOf('ab').getAttribute('stroke-width')).toBe('48');
    act(() => actions().setCamera({ x: 0, y: 0, zoom: 3 }));
    expect(hitOf('ab').getAttribute('stroke-width')).toBe('4');
    // CSS width = world width * zoom stays >= 12.
    expect(Number(hitOf('ab').getAttribute('stroke-width')) * 3).toBeGreaterThanOrEqual(12);
  });

  it('selects a string with a primary press in select mode', () => {
    renderLayer();
    const hit = hitOf('ab');
    expect(hit.hasAttribute('data-board-interactive')).toBe(true);
    expect(hit.closest('[data-board-interactive]')).toBe(hit);
    expect(hit.style.pointerEvents).toBe('stroke');

    fireEvent.pointerDown(hit, { button: 1 });
    expect(useBoardStore.getState().ui.selection).toBeNull();
    fireEvent.pointerDown(hit, { button: 0 });
    expect(useBoardStore.getState().ui.selection).toEqual({ kind: 'connection', id: 'ab' });

    const group = document.querySelector('[data-connection-id="ab"]')!;
    expect(group.getAttribute('data-selected')).toBe('true');
    expect(coreOf('ab').getAttribute('stroke')).toBe('#B52C39');
    // Selection does not change geometry or the document.
    expect(useBoardStore.getState().history.past).toHaveLength(0);
    expect(useBoardStore.getState().ui.dragPreview).toBeNull();

    act(() => actions().select(null));
    expect(group.getAttribute('data-selected')).toBeNull();
  });

  it('does not take pointer input in pan or connect mode', () => {
    renderLayer();
    for (const tool of ['pan', 'connect'] as const) {
      act(() => actions().setTool(tool));
      const hit = hitOf('ab');
      expect(hit.style.pointerEvents).toBe('none');
      expect(hit.hasAttribute('data-board-interactive')).toBe(false);
      fireEvent.pointerDown(hit, { button: 0 });
      expect(useBoardStore.getState().ui.selection).toBeNull();
    }
    act(() => actions().setTool('select'));
    expect(hitOf('ab').style.pointerEvents).toBe('stroke');
  });

  it('keeps visual layers non-interactive', () => {
    renderLayer();
    const visual = document.querySelectorAll(
      '[data-connection-id="ab"] path:not(.pb-string__hit)',
    );
    for (const p of visual) {
      expect(p.hasAttribute('data-board-interactive')).toBe(false);
      expect((p as SVGPathElement).style.pointerEvents).toBe('');
    }
  });
});

describe('StringsLayer connect draft', () => {
  beforeEach(() => resetTestStore());

  const draft = () => screen.queryByTestId('string-draft');

  it('draws from the source fastener to the pointer and clears on Escape, completion and tool change', () => {
    renderLayer({ ...makeTestBoard(), connections: [] });
    act(() => actions().setTool('connect'));
    expect(draft()).toBeNull();

    act(() => {
      actions().chooseConnectEndpoint('a');
    });
    expect(draft()).toBeNull(); // no pointer yet

    act(() => actions().setPointerWorld({ x: -40, y: 300 }));
    const core = draft()!.querySelector('.pb-string-draft__core')!;
    const nums = parsePath(core.getAttribute('d')!);
    expect([nums[0], nums[1]]).toEqual([120, 12.8]);
    expect([nums[4], nums[5]]).toEqual([-40, 300]);
    expect(draft()!.querySelector('[data-board-interactive]')).toBeNull();

    // Escape is handled by Controls through cancelInteraction.
    act(() => actions().cancelInteraction());
    expect(draft()).toBeNull();

    act(() => {
      actions().chooseConnectEndpoint('a');
      actions().setPointerWorld({ x: 500, y: 500 });
    });
    expect(draft()).not.toBeNull();
    act(() => actions().setTool('select'));
    expect(draft()).toBeNull();

    act(() => {
      actions().setTool('connect');
      actions().chooseConnectEndpoint('a');
      actions().setPointerWorld({ x: 500, y: 500 });
    });
    expect(draft()).not.toBeNull();
    let created: string | null = null;
    act(() => {
      const r = actions().chooseConnectEndpoint('b');
      if (r.ok) created = r.value;
    });
    expect(created).not.toBeNull();
    expect(draft()).toBeNull();
    expect(coreOf(created!)).toBeTruthy();
  });

  it('follows a dragged source note', () => {
    renderLayer({ ...makeTestBoard(), connections: [] });
    act(() => {
      actions().setTool('connect');
      actions().chooseConnectEndpoint('a');
      actions().setPointerWorld({ x: 0, y: 0 });
      actions().setDragPreview({ noteId: 'a', x: 100, y: 100 });
    });
    const core = draft()!.querySelector('.pb-string-draft__core')!;
    expect(parsePath(core.getAttribute('d')!).slice(0, 2)).toEqual([220, 112.8]);
  });
});

describe('StringsLayer scale', () => {
  it('renders 400 links and updates only geometry touching a dragged note', () => {
    const notes = Array.from({ length: 200 }, (_, i) =>
      makeTestTextNote({ id: `n${i}`, x: (i % 20) * 300 - 3000, y: Math.floor(i / 20) * 250 - 1000 }),
    );
    const connections = Array.from({ length: 400 }, (_, i) => {
      const from = i % 200;
      const to = (from + 1 + Math.floor(i / 200) * 7) % 200;
      return makeTestConnection(`n${from}`, `n${to}`, { id: `c${i}`, slack: (i % 5) / 4 });
    });
    renderLayer({ ...makeEmptyBoard(), notes, connections });
    expect(document.querySelectorAll('.pb-string__hit')).toHaveLength(400);

    const snapshot = new Map<string, string>();
    for (const c of connections) snapshot.set(c.id, coreOf(c.id).getAttribute('d')!);

    act(() => actions().setDragPreview({ noteId: 'n5', x: 9000, y: 9000 }));
    for (const c of connections) {
      const touches = c.from === 'n5' || c.to === 'n5';
      const d = coreOf(c.id).getAttribute('d')!;
      if (touches) expect(d).not.toBe(snapshot.get(c.id));
      else expect(d).toBe(snapshot.get(c.id));
    }
  });
});
