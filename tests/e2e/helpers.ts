import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { BoardDocument, Camera, UIState } from '../../src/core/types';

type StoreSnapshot = {
  document: BoardDocument;
  ui: UIState;
  history: { past: number; future: number };
};

/** Read the store through the dev-only hook (see src/main.tsx). */
export async function getState(page: Page): Promise<StoreSnapshot> {
  return page.evaluate(() => {
    const store = (window as unknown as { __pinboardStore: { getState(): { document: BoardDocument; ui: UIState; history: { past: unknown[]; future: unknown[] } } } }).__pinboardStore;
    const s = store.getState();
    return {
      document: JSON.parse(JSON.stringify(s.document)) as BoardDocument,
      ui: JSON.parse(JSON.stringify(s.ui)) as UIState,
      history: { past: s.history.past.length, future: s.history.future.length },
    };
  });
}

/** Deterministic camera setup for a test step (store action, not a document edit). */
export async function setCamera(page: Page, camera: Camera): Promise<void> {
  await page.evaluate((cam) => {
    const store = (window as unknown as { __pinboardStore: { getState(): { actions: { setCamera(c: Camera): void } } } }).__pinboardStore;
    store.getState().actions.setCamera(cam);
  }, camera);
}

/** Replace the board with a trusted document (used only for workload/fixture setup). */
export async function loadDocument(page: Page, doc: BoardDocument, camera: Camera): Promise<void> {
  await page.evaluate(
    ([d, c]) => {
      const store = (window as unknown as { __pinboardStore: { getState(): { actions: { replaceDocument(d: BoardDocument, c: Camera): void } } } }).__pinboardStore;
      store.getState().actions.replaceDocument(d, c);
    },
    [doc, camera] as const,
  );
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

export async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByTestId('viewport')).toBeVisible();
  await expect(page.getByTestId('save-status')).toBeVisible();
}

export async function waitSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('save-status')).toContainText('Saved on this device', { timeout: 10_000 });
}

export async function center(page: Page, testId: string): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`No box for ${testId}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Screen-space start and end points of a rendered string path. */
export async function stringEnds(page: Page, connectionId: string) {
  return page.evaluate((id) => {
    const path = document.querySelector(`[data-testid="string-hit-${id}"]`) as SVGPathElement | null;
    if (!path) throw new Error(`No string ${id}`);
    const ctm = path.getScreenCTM();
    if (!ctm) throw new Error('No CTM');
    const total = path.getTotalLength();
    const map = (p: DOMPoint) => ({ x: p.x * ctm.a + p.y * ctm.c + ctm.e, y: p.x * ctm.b + p.y * ctm.d + ctm.f });
    return { start: map(path.getPointAtLength(0)), end: map(path.getPointAtLength(total)) };
  }, connectionId);
}

/** Screen point on a string at fraction t of its length. */
export async function stringPoint(page: Page, connectionId: string, t = 0.5) {
  return page.evaluate(
    ([id, frac]) => {
      const path = document.querySelector(`[data-testid="string-hit-${id}"]`) as SVGPathElement | null;
      if (!path) throw new Error(`No string ${id}`);
      const ctm = path.getScreenCTM()!;
      const p = path.getPointAtLength(path.getTotalLength() * frac);
      return { x: p.x * ctm.a + p.y * ctm.c + ctm.e, y: p.x * ctm.b + p.y * ctm.d + ctm.f };
    },
    [connectionId, t] as const,
  );
}

/** Click a string on its stroke (not its bounding-box center). */
export async function clickString(page: Page, connectionId: string, t = 0.5): Promise<void> {
  const p = await stringPoint(page, connectionId, t);
  await page.mouse.click(p.x, p.y);
}

export function expectNear(a: { x: number; y: number }, b: { x: number; y: number }, tolerance = 1.5): void {
  expect(Math.abs(a.x - b.x), `x ${a.x} vs ${b.x}`).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(a.y - b.y), `y ${a.y} vs ${b.y}`).toBeLessThanOrEqual(tolerance);
}

/** Drag with intermediate moves so thresholds trigger. */
export async function drag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  options: { button?: 'left' | 'middle'; steps?: number } = {},
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: options.button ?? 'left' });
  await page.mouse.move(to.x, to.y, { steps: options.steps ?? 8 });
  await page.mouse.up({ button: options.button ?? 'left' });
}

/** A blank board point well away from the default UI regions. */
export const BLANK = { x: 300, y: 700 };

export async function addTextCard(page: Page): Promise<string> {
  const before = (await getState(page)).document.notes.length;
  await page.getByRole('button', { name: 'Add text card' }).click();
  await expect.poll(async () => (await getState(page)).document.notes.length).toBe(before + 1);
  const s = await getState(page);
  return s.document.notes[s.document.notes.length - 1]!.id;
}

/** Open the in-place editor on a card, type text and commit with Ctrl+Enter. */
export async function editCard(page: Page, noteId: string, text: string): Promise<void> {
  await page.getByTestId(`note-${noteId}`).dblclick();
  const editor = page.locator('textarea[data-board-editor]');
  await expect(editor).toBeVisible();
  await editor.fill(text);
  await editor.press('Control+Enter');
  await expect(editor).toHaveCount(0);
}

export async function openBoardMenuItem(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Board menu' }).click();
  await page.getByRole('group', { name: 'Board menu' }).getByRole('button', { name }).click();
}
