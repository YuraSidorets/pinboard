import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissNotification, getNotifications, notify } from './notifications';
import { useBoardStore } from './store';
import { resetTestStore, TEST_VIEWPORT_RECT, TestViewport } from './testing';
import { useViewportApi } from './viewport-context';

function Probe() {
  const api = useViewportApi();
  const w = api.clientToWorld({ x: 240, y: 130 });
  return <span data-testid="probe">{`${w.x},${w.y}`}</span>;
}

beforeEach(() => resetTestStore());

describe('viewport context', () => {
  it('throws a useful error without a provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/must be used inside <Viewport>/);
    spy.mockRestore();
  });

  it('TestViewport converts with the fixed rect and live camera', () => {
    useBoardStore.getState().actions.setCamera({ x: 100, y: 50, zoom: 2 });
    render(
      <TestViewport>
        <Probe />
      </TestViewport>,
    );
    const x = (240 - TEST_VIEWPORT_RECT.left - 100) / 2;
    const y = (130 - TEST_VIEWPORT_RECT.top - 50) / 2;
    expect(screen.getByTestId('probe').textContent).toBe(`${x},${y}`);
  });
});

describe('notifications', () => {
  it('adds, collapses duplicates and dismisses', () => {
    const id = notify('Hello');
    notify('Hello');
    notify('Broken', 'error');
    expect(getNotifications().map((n) => n.message)).toEqual(['Hello', 'Broken']);
    expect(getNotifications()[1]!.kind).toBe('error');
    dismissNotification(id);
    expect(getNotifications().map((n) => n.message)).toEqual(['Hello', 'Broken']);
    for (const n of getNotifications()) dismissNotification(n.id);
    expect(getNotifications()).toHaveLength(0);
  });
});
