import { expect, test } from '@playwright/test';
import { BLANK, center, collectErrors, getState, openApp, setCamera, stringPoint } from './helpers';

test.describe('input ownership', () => {
  test('E11 editors keep native keys; global shortcuts work after blur', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    const s0 = await getState(page);
    const note = s0.document.notes.find((n) => n.kind === 'text')!;
    const card = page.getByTestId(`note-${note.id}`);

    await card.dblclick();
    const editor = page.locator('textarea[data-board-editor]');
    await expect(editor).toBeFocused();
    await editor.press('Control+End');
    await editor.pressSequentially(' ab');
    await editor.press('Control+z'); // native textarea undo
    await editor.press('Space');
    await editor.press('Backspace');
    await editor.press('Delete');
    await editor.pressSequentially('X');
    const sMid = await getState(page);
    expect(sMid.document).toEqual(s0.document); // nothing committed or deleted yet
    expect(sMid.ui.camera).toEqual(s0.ui.camera);
    expect(sMid.history.past).toBe(0);
    await editor.press('Control+Enter');
    await expect(editor).toHaveCount(0);

    const committed = (await getState(page)).document.notes.find((n) => n.id === note.id)!;
    expect(committed.kind === 'text' && committed.text.endsWith('X')).toBe(true);

    // Inspector fields: Delete/Backspace edit the field, not the board.
    await card.click();
    const width = page.getByTestId('note-inspector').getByLabel(/^Width/);
    await width.click();
    await width.press('End');
    await width.press('Backspace');
    await width.press('Delete');
    await width.press('Escape');
    expect((await getState(page)).document.notes.some((n) => n.id === note.id)).toBe(true);

    // After blur, global undo reverts the text commit.
    await page.mouse.click(BLANK.x, BLANK.y);
    await page.keyboard.press('Control+z');
    const reverted = (await getState(page)).document.notes.find((n) => n.id === note.id)!;
    expect(reverted).toEqual(note);
    expect(errors).toEqual([]);
  });

  test('E12 one gesture owner for middle, Space and hand drags; blank click; Escape', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    await setCamera(page, { x: 700, y: 450, zoom: 1 });
    const s0 = await getState(page);
    const note = s0.document.notes[0]!;
    const conn = s0.document.connections[0]!;

    // Middle-button drag starting on a card pans, card stays put.
    let c = await center(page, `note-${note.id}`);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(c.x + 80, c.y + 40, { steps: 6 });
    await page.mouse.up({ button: 'middle' });
    let s = await getState(page);
    expect(s.ui.camera).toMatchObject({ x: 780, y: 490 });
    expect(s.document).toEqual(s0.document);

    // Space + drag starting on a card pans.
    c = await center(page, `note-${note.id}`);
    await page.mouse.move(c.x, c.y);
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(c.x - 50, c.y - 30, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    s = await getState(page);
    expect(s.ui.camera).toMatchObject({ x: 730, y: 460 });
    expect(s.document).toEqual(s0.document);

    // Hand tool drag starting on a string pans and does not select it.
    await page.getByRole('button', { name: /^Hand/ }).click();
    await page.mouse.click(BLANK.x, BLANK.y);
    const p = await stringPoint(page, conn.id, 0.5);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 20, p.y + 20, { steps: 4 });
    await page.mouse.up();
    s = await getState(page);
    expect(s.ui.camera).toMatchObject({ x: 750, y: 480 });
    expect(s.ui.selection).toBeNull();
    expect(s.document.connections).toEqual(s0.document.connections);

    // Select a card, then a blank click clears the selection.
    await page.getByRole('button', { name: /^Select/ }).click();
    await page.getByTestId(`note-${note.id}`).click();
    expect((await getState(page)).ui.selection).toEqual({ kind: 'note', id: note.id });
    await page.mouse.click(BLANK.x, BLANK.y);
    expect((await getState(page)).ui.selection).toBeNull();

    // Connect mode: Escape clears a pending endpoint and creates nothing.
    await page.getByRole('button', { name: /^Connect/ }).click();
    await page.getByTestId(`note-${note.id}`).click();
    expect((await getState(page)).ui.connectFromId).toBe(note.id);
    await page.mouse.move(BLANK.x, BLANK.y);
    await expect(page.getByTestId('string-draft')).toHaveCount(1);
    await page.keyboard.press('Escape');
    s = await getState(page);
    expect(s.ui.connectFromId).toBeNull();
    await expect(page.getByTestId('string-draft')).toHaveCount(0);
    expect(s.document.connections).toEqual(s0.document.connections);
    expect(errors).toEqual([]);
  });
});
