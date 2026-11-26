/**
 * Test fixtures for feature agents. Import from "@/core/testing" in tests only.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  DEFAULT_ANCHOR,
  DEFAULT_FASTENER_COLOR,
  DEFAULT_PAPER_COLOR,
  DEFAULT_TEXT_COLOR,
  makeEmptyBoard,
} from './defaults';
import { clearNotifications } from './notifications';
import { resetBoardStore, useBoardStore } from './store';
import { createViewportApi, ViewportApiProvider } from './viewport-context';
import type { BoardDocument, Camera, Connection, ImageNote, Rect, TextNote } from './types';

/** Known viewport rectangle used by fixtures: nonzero offset on purpose. */
export const TEST_VIEWPORT_RECT: Rect = { left: 40, top: 30, width: 1000, height: 700 };

/** 1x1 PNG. */
export const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

let counter = 0;
const nextTestId = (prefix: string) => `${prefix}-${++counter}`;

export function makeTestTextNote(partial: Partial<TextNote> = {}): TextNote {
  return {
    id: nextTestId('note'),
    kind: 'text',
    x: 0,
    y: 0,
    width: 240,
    height: 160,
    rotationDeg: 0,
    anchor: { ...DEFAULT_ANCHOR },
    paperStyle: 'paper',
    paperColor: DEFAULT_PAPER_COLOR,
    textColor: DEFAULT_TEXT_COLOR,
    fastener: { kind: 'auto', color: DEFAULT_FASTENER_COLOR },
    text: '',
    ...partial,
  };
}

export function makeTestImageNote(partial: Partial<ImageNote> = {}): ImageNote {
  return {
    id: nextTestId('photo'),
    kind: 'image',
    x: 0,
    y: 0,
    width: 260,
    height: 240,
    rotationDeg: 0,
    anchor: { ...DEFAULT_ANCHOR },
    paperStyle: 'photo',
    paperColor: '#FFFFFF',
    textColor: DEFAULT_TEXT_COLOR,
    fastener: { kind: 'auto', color: DEFAULT_FASTENER_COLOR },
    image: { dataUrl: TINY_PNG_DATA_URL, mime: 'image/png', alt: 'test image' },
    caption: '',
    ...partial,
  };
}

export function makeTestConnection(from: string, to: string, partial: Partial<Connection> = {}): Connection {
  return { id: nextTestId('conn'), from, to, color: '#B52C39', width: 1.5, slack: 0.25, ...partial };
}

/** Two text notes ("a" at 0,0 and "b" at 400,200) and one link "ab". */
export function makeTestBoard(): BoardDocument {
  const a = makeTestTextNote({ id: 'a', x: 0, y: 0, text: 'Alpha' });
  const b = makeTestTextNote({ id: 'b', x: 400, y: 200, text: 'Beta' });
  return {
    ...makeEmptyBoard('Test board'),
    notes: [a, b],
    connections: [makeTestConnection('a', 'b', { id: 'ab' })],
  };
}

/** Reset the shared app store and notifications for an isolated test. */
export function resetTestStore(document?: BoardDocument, camera?: Camera): void {
  resetBoardStore(document, camera);
  clearNotifications();
}

/**
 * Provides a ViewportApi with a fixed rect and the live store camera, without
 * the real Viewport feature. Children render as-is (no world transform).
 */
export function TestViewport(props: { children?: ReactNode; rect?: Rect }) {
  const rect = props.rect ?? TEST_VIEWPORT_RECT;
  const api = useMemo(
    () => createViewportApi(() => rect, () => useBoardStore.getState().ui.camera),
    [rect],
  );
  return <ViewportApiProvider api={api}>{props.children}</ViewportApiProvider>;
}
