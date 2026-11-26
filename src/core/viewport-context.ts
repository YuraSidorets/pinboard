/**
 * Viewport coordinate context (§7). The real provider instance belongs to the
 * viewport feature; tests can use `TestViewport` from "@/core/testing".
 */
import { createContext, createElement, useContext } from 'react';
import type { ReactNode } from 'react';
import { clientToWorld, worldToClient } from './geometry';
import type { Camera, Rect, Vec2, ViewportApi } from './types';

export const ViewportApiContext = createContext<ViewportApi | null>(null);
ViewportApiContext.displayName = 'ViewportApiContext';

export function ViewportApiProvider(props: { api: ViewportApi; children?: ReactNode }) {
  return createElement(ViewportApiContext.Provider, { value: props.api }, props.children);
}

/** Access the viewport API. Throws a descriptive error outside a provider. */
export function useViewportApi(): ViewportApi {
  const api = useContext(ViewportApiContext);
  if (!api) {
    throw new Error(
      'useViewportApi() must be used inside <Viewport> or <ViewportApiProvider>. ' +
        'In tests, wrap the component with <TestViewport> from "@/core/testing".',
    );
  }
  return api;
}

/**
 * Build a ViewportApi from live getters. Getters are called on every
 * conversion so active gestures never use a stale camera or rect.
 */
export function createViewportApi(getRect: () => Rect, getCamera: () => Camera): ViewportApi {
  return {
    getRect,
    clientToWorld: (point: Vec2) => clientToWorld(point, getRect(), getCamera()),
    worldToClient: (point: Vec2) => worldToClient(point, getRect(), getCamera()),
  };
}
