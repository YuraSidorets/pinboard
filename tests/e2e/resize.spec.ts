import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { BoardDocument, Camera, TextNote } from '../../src/core/types';
import { center, collectErrors, expectNear, getState, loadDocument, openApp, stringEnds } from './helpers';

function textNote(partial: Partial<TextNote> & Pick<TextNote, 'id' | 'x' | 'y'>): TextNote {
  return {
    kind: 'text',
    width: 240,
    height: 160,
    rotationDeg: 0,
    anchor: { u: 0.5, v: 0.08 },
    paperStyle: 'paper',
    paperColor: '#FFF4D6',
    textColor: '#292724',
    fastener: { kind: 'auto', color: '#B72E36' },
    text: '',
    ...partial,
  };
}

/** Board with card "a" (the one resized) linked to card "b". */
async function setupBoard(page: Page, a: Partial<TextNote>, camera: Camera): Promise<void> {
  const base = (await getState(page)).document;
  const doc: BoardDocument = {
    ...base,
    notes: [textNote({ id: 'a', x: 0, y: 0, text: 'Resize me', ...a }), textNote({ id: 'b', x: 520, y: 320, text: 'Other' })],
    connections: [{ id: 'ab', from: 'a', to: 'b', color: '#B52C39', width: 1.5, slack: 0.25 }],
  };
  await loadDocument(page, doc, camera);
  await expect(page.getByTestId('note-a')).toBeVisible();
}

async function selectA(page: Page): Promise<void> {
  // Lower-left part of the card: away from the yarn and from the handles.
  await page.getByTestId('note-a').click({ position: { x: 40, y: 110 } });
  await expect(page.getByTestId('resize-frame-a')).toBeVisible();
  expect((await getState(page)).ui.selection).toEqual({ kind: 'note', id: 'a' });
}

/** Yarn ends sit on the two fastener centers. */
async function expectYarnAttached(page: Page): Promise<void> {
  const ends = await stringEnds(page, 'ab');
  expectNear(ends.start, await center(page, 'fastener-a'));
  expectNear(ends.end, await center(page, 'fastener-b'));
}

async function noteA(page: Page): Promise<TextNote> {
  return (await getState(page)).document.notes.find((n) => n.id === 'a') as TextNote;
}

test.describe('direct resize handles', () => {
  test('bottom-right handle resizes; top-left stays fixed; yarn stays attached; one undo restores', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await setupBoard(page, {}, { x: 200, y: 150, zoom: 1.5 });
    await selectA(page);
    const history0 = (await getState(page)).history.past;
    const topLeft0 = await center(page, 'resize-nw-a');
    const se = await center(page, 'resize-se-a');

    await page.mouse.move(se.x, se.y);
    await page.mouse.down();
    await page.mouse.move(se.x + 60, se.y + 30, { steps: 5 });
    // During the drag: preview only, paper/pin/yarn follow, top-left fixed.
    const mid = await getState(page);
    expect(mid.ui.dragPreview).toMatchObject({ noteId: 'a', width: 280, height: 180 });
    expect(mid.document.notes[0]).toMatchObject({ width: 240, height: 160 });
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    await expectYarnAttached(page);
    await page.mouse.move(se.x + 150, se.y + 90, { steps: 5 });
    await page.mouse.up();

    const after = await getState(page);
    expect(after.ui.dragPreview).toBeNull();
    expect(after.document.notes[0]).toMatchObject({ x: 0, y: 0, width: 340, height: 220 });
    expect(after.history.past).toBe(history0 + 1);
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    expectNear(await center(page, 'resize-se-a'), { x: se.x + 150, y: se.y + 90 });
    const box = (await page.getByTestId('note-a').boundingBox())!;
    expect(box.width).toBeCloseTo(340 * 1.5, 0);
    expect(box.height).toBeCloseTo(220 * 1.5, 0);
    await expectYarnAttached(page);

    // One undo restores the size.
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await noteA(page)).width).toBe(240);
    expect(await noteA(page)).toMatchObject({ x: 0, y: 0, width: 240, height: 160 });
    expect((await getState(page)).history.past).toBe(history0);
    await expectYarnAttached(page);
    expect(errors).toEqual([]);
  });

  test('rotated card: the opposite corner stays fixed on screen and the size follows the local delta', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const rotationDeg = 30;
    await setupBoard(page, { x: 40, y: 30, rotationDeg, anchor: { u: 0.3, v: 0.2 } }, { x: 260, y: 180, zoom: 1.25 });
    await selectA(page);
    const topLeft0 = await center(page, 'resize-nw-a');
    const se = await center(page, 'resize-se-a');
    const d = { x: 50, y: 70 }; // screen px

    await page.mouse.move(se.x, se.y);
    await page.mouse.down();
    await page.mouse.move(se.x + d.x / 2, se.y + d.y / 2, { steps: 4 });
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    await expectYarnAttached(page);
    await page.mouse.move(se.x + d.x, se.y + d.y, { steps: 4 });
    await page.mouse.up();

    // Expected size: the world delta rotated into the card frame.
    const rad = (rotationDeg * Math.PI) / 180;
    const wx = d.x / 1.25;
    const wy = d.y / 1.25;
    const lx = wx * Math.cos(rad) + wy * Math.sin(rad);
    const ly = -wx * Math.sin(rad) + wy * Math.cos(rad);
    const n = await noteA(page);
    expect(n.width).toBeCloseTo(240 + lx, 4);
    expect(n.height).toBeCloseTo(160 + ly, 4);
    expect(n.rotationDeg).toBe(rotationDeg);
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    expectNear(await center(page, 'resize-se-a'), { x: se.x + d.x, y: se.y + d.y });
    await expectYarnAttached(page);
    expect(errors).toEqual([]);
  });

  test('clamps at the minimum size with the opposite corner fixed; Escape cancels a drag', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await setupBoard(page, { x: 20, y: 10, rotationDeg: -15 }, { x: 240, y: 160, zoom: 1 });
    await selectA(page);
    const history0 = (await getState(page)).history.past;
    const topLeft0 = await center(page, 'resize-nw-a');
    let se = await center(page, 'resize-se-a');

    await page.mouse.move(se.x, se.y);
    await page.mouse.down();
    await page.mouse.move(se.x - 400, se.y - 400, { steps: 8 });
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    await page.mouse.up();
    expect(await noteA(page)).toMatchObject({ width: 80, height: 80 });
    expectNear(await center(page, 'resize-nw-a'), topLeft0);
    await expectYarnAttached(page);
    expect((await getState(page)).history.past).toBe(history0 + 1);

    // Escape during a drag: no commit, no history entry, preview cleared.
    const before = await noteA(page);
    se = await center(page, 'resize-se-a');
    await page.mouse.move(se.x, se.y);
    await page.mouse.down();
    await page.mouse.move(se.x + 120, se.y + 80, { steps: 5 });
    expect((await getState(page)).ui.dragPreview).not.toBeNull();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    const s = await getState(page);
    expect(s.ui.dragPreview).toBeNull();
    expect(s.document.notes[0]).toEqual(before);
    expect(s.history.past).toBe(history0 + 1);
    await expectYarnAttached(page);
    expect(errors).toEqual([]);
  });
});
