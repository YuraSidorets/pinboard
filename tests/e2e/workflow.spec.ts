import { expect, test } from '@playwright/test';
import {
  addTextCard,
  BLANK,
  center,
  clickString,
  collectErrors,
  drag,
  editCard,
  expectNear,
  getState,
  openApp,
  openBoardMenuItem,
  setCamera,
  stringEnds,
} from './helpers';

test.describe('core workflow', () => {
  test('E01 create two notes, edit, drag, rotate and link', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);

    const a = await addTextCard(page);
    const aCenter = await center(page, `note-${a}`);
    await drag(page, aCenter, { x: aCenter.x - 420, y: aCenter.y + 60 });
    const b = await addTextCard(page);

    await editCard(page, a, 'First idea\nsecond line');
    await editCard(page, b, 'Second idea');

    // Rotate A from the inspector.
    await page.getByTestId(`note-${a}`).click();
    const rotation = page.getByLabel('Rotation', { exact: false });
    await rotation.fill('12');
    await rotation.press('Enter');
    await expect.poll(async () => (await getState(page)).document.notes.find((n) => n.id === a)?.rotationDeg).toBe(12);

    // Link A → B in connect mode.
    await page.getByRole('button', { name: /^Connect/ }).click();
    await page.getByTestId(`note-${a}`).click();
    await expect(page.getByTestId('string-draft')).toHaveCount(1);
    await page.getByTestId(`note-${b}`).click();

    const s = await getState(page);
    expect(s.document.connections).toHaveLength(1);
    const conn = s.document.connections[0]!;
    expect(new Set([conn.from, conn.to])).toEqual(new Set([a, b]));
    const na = s.document.notes.find((n) => n.id === a)!;
    const nb = s.document.notes.find((n) => n.id === b)!;
    expect(na.kind === 'text' && na.text).toBe('First idea\nsecond line');
    expect(nb.kind === 'text' && nb.text).toBe('Second idea');
    expect(nb.x - na.x).toBeGreaterThan(150);

    // Paper, pins and yarn visible; yarn ends on the pin centers.
    await expect(page.getByTestId(`note-${a}`)).toBeVisible();
    await expect(page.getByTestId(`fastener-${a}`)).toBeVisible();
    await expect(page.getByTestId(`string-hit-${conn.id}`)).toHaveCount(1);
    const ends = await stringEnds(page, conn.id);
    expectNear(ends.start, await center(page, `fastener-${conn.from}`));
    expectNear(ends.end, await center(page, `fastener-${conn.to}`));
    await expect(page.getByTestId(`note-${a}`)).toContainText('First idea');
    expect(errors).toEqual([]);
  });

  test('E02 zoom at cursor, pan, drag at 200%, then fit', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    const rect = (await page.getByTestId('viewport').boundingBox())!;

    // Zoom at an off-center cursor keeps the world point fixed.
    const cursor = { x: 1010, y: 300 };
    const before = await getState(page);
    const worldBefore = {
      x: (cursor.x - rect.x - before.ui.camera.x) / before.ui.camera.zoom,
      y: (cursor.y - rect.y - before.ui.camera.y) / before.ui.camera.zoom,
    };
    await page.mouse.move(cursor.x, cursor.y);
    await page.mouse.wheel(0, -240);
    await expect.poll(async () => (await getState(page)).ui.camera.zoom).not.toBe(before.ui.camera.zoom);
    const after = await getState(page);
    expect(after.ui.camera.zoom).toBeGreaterThan(before.ui.camera.zoom);
    expectNear(
      {
        x: (cursor.x - rect.x - after.ui.camera.x) / after.ui.camera.zoom,
        y: (cursor.y - rect.y - after.ui.camera.y) / after.ui.camera.zoom,
      },
      worldBefore,
      0.01,
    );
    expect(after.history.past).toBe(0);

    // Pan by dragging blank surface.
    await setCamera(page, { x: 400, y: 300, zoom: 1 });
    const blank = { x: 200, y: 820 };
    await drag(page, blank, { x: blank.x + 150, y: blank.y - 90 });
    const panned = await getState(page);
    expect(panned.ui.camera.x).toBeCloseTo(550, 0);
    expect(panned.ui.camera.y).toBeCloseTo(210, 0);

    // Drag a note at 200%: world delta = screen delta / zoom.
    const note = panned.document.notes[4]!;
    await setCamera(page, { x: 600 - (note.x + note.width / 2) * 2, y: 450 - (note.y + note.height / 2) * 2, zoom: 2 });
    const start = await center(page, `note-${note.id}`);
    await drag(page, start, { x: start.x + 100, y: start.y + 60 }, { steps: 10 });
    const moved = (await getState(page)).document.notes.find((n) => n.id === note.id)!;
    expect(moved.x - note.x).toBeCloseTo(50, 1);
    expect(moved.y - note.y).toBeCloseTo(30, 1);

    // Fit shows every rotated card inside the free area.
    await page.getByRole('button', { name: 'Fit all cards' }).click();
    const toolbar = (await page.getByTestId('toolbar').boundingBox())!;
    const zoombar = (await page.getByTestId('zoombar').boundingBox())!;
    for (const n of (await getState(page)).document.notes) {
      const box = (await page.getByTestId(`note-${n.id}`).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(rect.x);
      expect(box.x + box.width).toBeLessThanOrEqual(rect.x + rect.width);
      expect(box.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(zoombar.y + 1);
    }
    expect(errors).toEqual([]);
  });

  test('E03 magnetic switch, tints and colors keep geometry and links', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    const s0 = await getState(page);
    const autoNote = s0.document.notes.find((n) => n.fastener.kind === 'auto')!;
    await expect(page.getByTestId(`fastener-${autoNote.id}`)).toHaveAttribute('data-fastener-kind', 'pin');

    await openBoardMenuItem(page, 'Board settings');
    const settings = page.getByTestId('board-settings');
    const corkTint = settings.getByLabel('Cork tint', { exact: true });
    await corkTint.fill('#8F6A3E');
    await corkTint.press('Enter');
    await settings.getByRole('button', { name: /magnetic/i }).click();
    await expect(page.getByTestId('material-surface')).toHaveAttribute('data-material', 'magnetic');
    await expect(page.getByTestId(`fastener-${autoNote.id}`)).toHaveAttribute('data-fastener-kind', 'magnet');
    const boardTint = settings.getByLabel('Whiteboard tint', { exact: true });
    await boardTint.fill('#D9E2E8');
    await boardTint.press('Enter');
    await settings.getByRole('button', { name: 'Close board settings' }).click();

    // Paper, text, fastener and yarn colors from the inspectors.
    await page.getByTestId(`note-${autoNote.id}`).click();
    const inspector = page.getByTestId('note-inspector');
    for (const [label, value] of [
      ['Paper color', '#E8F0FF'],
      ['Text color', '#1A2B3C'],
      ['Fastener color', '#22AA55'],
    ] as const) {
      const field = inspector.getByLabel(label, { exact: true });
      await field.fill(value);
      await field.press('Enter');
    }
    const conn = s0.document.connections[0]!;
    await clickString(page, conn.id);
    const yarn = page.getByTestId('string-inspector').getByLabel('String color', { exact: true });
    await yarn.fill('#123456');
    await yarn.press('Enter');

    const s1 = await getState(page);
    const n1 = s1.document.notes.find((n) => n.id === autoNote.id)!;
    expect(n1).toMatchObject({ paperColor: '#E8F0FF', textColor: '#1A2B3C', fastener: { kind: 'auto', color: '#22AA55' } });
    expect(s1.document.connections.find((c) => c.id === conn.id)!.color).toBe('#123456');
    expect(s1.document.connections.map((c) => [c.from, c.to])).toEqual(s0.document.connections.map((c) => [c.from, c.to]));
    expect(s1.document.notes.map((n) => [n.x, n.y, n.width, n.height, n.rotationDeg])).toEqual(
      s0.document.notes.map((n) => [n.x, n.y, n.width, n.height, n.rotationDeg]),
    );

    // Switching back restores the custom cork tint.
    await page.keyboard.press('Escape');
    await openBoardMenuItem(page, 'Board settings');
    await page.getByTestId('board-settings').getByRole('button', { name: /^cork/i }).click();
    await expect(page.getByTestId('material-surface')).toHaveAttribute('data-tint', /8F6A3E/i);
    await expect(page.getByTestId(`fastener-${autoNote.id}`)).toHaveAttribute('data-fastener-kind', 'pin');
    const s2 = await getState(page);
    expect(s2.document.appearance.surfaceColors).toEqual({ cork: '#8F6A3E', magnetic: '#D9E2E8' });
    expect(errors).toEqual([]);
  });

  test('E04 strings follow moves and resizes; slack, width, delete and undo', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    const s0 = await getState(page);
    const conn = s0.document.connections[0]!;
    const movedId = conn.to;

    for (const [dx, dy] of [[60, 20], [-40, 50], [90, -30]] as const) {
      const c = await center(page, `note-${movedId}`);
      await page.mouse.move(c.x, c.y);
      await page.mouse.down();
      await page.mouse.move(c.x + dx / 2, c.y + dy / 2, { steps: 4 });
      // Mid-drag the yarn already follows the pin.
      expectNear((await stringEnds(page, conn.id)).end, await center(page, `fastener-${movedId}`));
      await page.mouse.move(c.x + dx, c.y + dy, { steps: 4 });
      await page.mouse.up();
      expectNear((await stringEnds(page, conn.id)).end, await center(page, `fastener-${movedId}`));
    }

    // Resize from the inspector; pin and yarn move with it.
    await page.getByTestId(`note-${movedId}`).click();
    const width = page.getByTestId('note-inspector').getByLabel(/^Width/);
    await width.fill('400');
    await width.press('Enter');
    await expect.poll(async () => (await getState(page)).document.notes.find((n) => n.id === movedId)!.width).toBe(400);
    expectNear((await stringEnds(page, conn.id)).end, await center(page, `fastener-${movedId}`));

    // Slack and thickness.
    await page.keyboard.press('Escape');
    await clickString(page, conn.id);
    const inspector = page.getByTestId('string-inspector');
    const d0 = await page.getByTestId(`string-hit-${conn.id}`).getAttribute('d');
    const slack = inspector.getByLabel(/^Slack/);
    await slack.fill('0');
    await slack.press('Enter');
    const thickness = inspector.getByLabel(/^Thickness/);
    await thickness.fill('3');
    await thickness.press('Enter');
    await expect.poll(async () => (await getState(page)).document.connections.find((c) => c.id === conn.id)).toMatchObject({ slack: 0, width: 3 });
    expect(await page.getByTestId(`string-hit-${conn.id}`).getAttribute('d')).not.toBe(d0);

    // Delete and undo.
    await inspector.getByRole('button', { name: /Delete string/ }).click();
    await expect(page.getByTestId(`string-hit-${conn.id}`)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(page.getByTestId(`string-hit-${conn.id}`)).toHaveCount(1);
    expect((await getState(page)).document.connections.find((c) => c.id === conn.id)).toMatchObject({ slack: 0, width: 3 });
    expect(errors).toEqual([]);
  });

  test('E05 delete linked note, undo, redo, then a new change clears redo', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    await setCamera(page, { x: 700, y: 420, zoom: 0.9 });
    const s0 = await getState(page);
    const hub = s0.document.notes[1]!; // linked to two notes
    const incident = s0.document.connections.filter((c) => c.from === hub.id || c.to === hub.id);
    expect(incident.length).toBeGreaterThanOrEqual(2);

    await page.getByTestId(`note-${hub.id}`).click();
    await page.keyboard.press('Delete');
    let s = await getState(page);
    expect(s.document.notes.some((n) => n.id === hub.id)).toBe(false);
    expect(s.document.connections).toHaveLength(s0.document.connections.length - incident.length);

    await page.getByRole('button', { name: 'Undo' }).click();
    s = await getState(page);
    expect(s.document.notes.map((n) => n.id)).toEqual(s0.document.notes.map((n) => n.id));
    expect(s.document.connections.map((c) => c.id)).toEqual(s0.document.connections.map((c) => c.id));

    await page.getByRole('button', { name: 'Redo' }).click();
    s = await getState(page);
    expect(s.document.connections).toHaveLength(s0.document.connections.length - incident.length);

    await page.getByRole('button', { name: 'Undo' }).click();
    await addTextCard(page);
    s = await getState(page);
    expect(s.history.future).toBe(0);
    await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled();
    expect(s.ui.camera).toEqual({ x: 700, y: 420, zoom: 0.9 });
    expect(errors).toEqual([]);
  });

  test('E06 photo upload with caption, linked to a text note', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    const textId = await addTextCard(page);
    const c = await center(page, `note-${textId}`);
    await drag(page, c, { x: c.x - 340, y: c.y });

    // 2x2 PNG generated in the test (no network).
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.getByTestId('photo-input').setInputFiles({ name: 'tiny-photo.png', mimeType: 'image/png', buffer: png });
    await expect.poll(async () => (await getState(page)).document.notes.length).toBe(2);
    const photo = (await getState(page)).document.notes.find((n) => n.kind === 'image')!;
    const card = page.getByTestId(`note-${photo.id}`);
    await expect(card.locator('img')).toBeVisible();
    await expect(card.locator('img')).toHaveAttribute('alt', /tiny.photo/);

    await editCard(page, photo.id, 'A tiny photo');
    await expect(card).toContainText('A tiny photo');

    await page.getByRole('button', { name: /^Connect/ }).click();
    await card.click();
    await page.getByTestId(`note-${textId}`).click();
    await page.getByRole('button', { name: /^Select/ }).click();
    await editCard(page, textId, 'Still editable');

    const s = await getState(page);
    expect(s.document.connections).toHaveLength(1);
    const p = s.document.notes.find((n) => n.id === photo.id)!;
    expect(p.kind === 'image' && p.caption).toBe('A tiny photo');
    expect(p.kind === 'image' && p.image.mime).toBe('image/png');
    const t = s.document.notes.find((n) => n.id === textId)!;
    expect(t.kind === 'text' && t.text).toBe('Still editable');
    await page.mouse.click(BLANK.x, BLANK.y);
    expect(errors).toEqual([]);
  });
});
