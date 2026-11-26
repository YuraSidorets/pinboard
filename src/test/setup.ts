import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom does not implement pointer capture or ResizeObserver. These inert
// shims only exist so components can call the APIs under test.
type CaptureProto = Element & {
  setPointerCapture?: (id: number) => void;
  releasePointerCapture?: (id: number) => void;
  hasPointerCapture?: (id: number) => boolean;
};

if (typeof Element !== 'undefined') {
  const proto = Element.prototype as CaptureProto;
  const captured = new WeakMap<Element, Set<number>>();
  if (!proto.setPointerCapture) {
    proto.setPointerCapture = function (this: Element, id: number) {
      const ids = captured.get(this) ?? new Set<number>();
      ids.add(id);
      captured.set(this, ids);
    };
    proto.releasePointerCapture = function (this: Element, id: number) {
      captured.get(this)?.delete(id);
    };
    proto.hasPointerCapture = function (this: Element, id: number) {
      return captured.get(this)?.has(id) ?? false;
    };
  }
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

if (typeof globalThis.PointerEvent === 'undefined' && typeof MouseEvent !== 'undefined') {
  class PointerEventShim extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
      this.isPrimary = init.isPrimary ?? true;
    }
  }
  globalThis.PointerEvent = PointerEventShim as unknown as typeof PointerEvent;
}
