/**
 * FOUNDATION STUB. Owned by agent 01 (feature/viewport), who replaces it.
 * Supplies the viewport context and the layer structure from the contract,
 * but implements no gestures (no pan, zoom or pointer routing).
 */
import { useMemo, useRef } from 'react';
import { createViewportApi, useBoardStore, ViewportApiProvider } from '@/core';
import type { Rect, ViewportProps } from '@/core';

export function Viewport(props: ViewportProps) {
  const ref = useRef<HTMLDivElement>(null);
  const camera = useBoardStore((s) => s.ui.camera);
  const api = useMemo(
    () =>
      createViewportApi(
        (): Rect => {
          const r = ref.current?.getBoundingClientRect();
          return r ? { left: r.left, top: r.top, width: r.width, height: r.height } : { left: 0, top: 0, width: 0, height: 0 };
        },
        () => useBoardStore.getState().ui.camera,
      ),
    [],
  );
  const transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`;
  const world = { position: 'absolute', inset: 0, transformOrigin: '0 0', transform, pointerEvents: 'none' } as const;
  const layer = { position: 'absolute', inset: 0, pointerEvents: 'none' } as const;
  return (
    <ViewportApiProvider api={api}>
      <div ref={ref} data-testid="viewport" data-stub="viewport" style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <div style={layer}>{props.background}</div>
        <div style={world}>{props.notes}</div>
        <div style={layer}>{props.connections}</div>
        <div style={world}>{props.fasteners}</div>
        <div style={layer}>{props.chrome}</div>
      </div>
    </ViewportApiProvider>
  );
}
