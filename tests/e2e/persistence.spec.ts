import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { addTextCard, collectErrors, editCard, getState, openApp, openBoardMenuItem, waitSaved } from './helpers';

async function readStoredRecord(page: Page): Promise<unknown> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('pinboard-local', 1);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('snapshots', 'readonly');
          const req = tx.objectStore('snapshots').get('current');
          req.onsuccess = () => {
            resolve(req.result === undefined ? null : JSON.parse(JSON.stringify(req.result)));
            db.close();
          };
          req.onerror = () => reject(req.error);
        };
      }),
  );
}

async function writeStoredRecord(page: Page, value: unknown): Promise<void> {
  await page.evaluate(
    (v) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pinboard-local', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('snapshots', 'readwrite');
          tx.objectStore('snapshots').put(v, 'current');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    value,
  );
}

test.describe('persistence', () => {
  test('E07 save after document and camera change, reload restores everything', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    const id = await addTextCard(page);
    await editCard(page, id, 'Persist me');
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 200);
    await page.getByTestId(`note-${id}`).click();
    await waitSaved(page);
    const before = await getState(page);

    await page.reload();
    await expect(page.getByTestId('viewport')).toBeVisible();
    const after = await getState(page);
    expect(after.document).toEqual(before.document);
    expect(after.ui.camera).toEqual(before.ui.camera);
    expect(after.ui).toMatchObject({ selection: null, dragPreview: null, editingNoteId: null, connectFromId: null, tool: 'select' });
    expect(after.history).toEqual({ past: 0, future: 0 });
    await expect(page.getByTestId(`note-${id}`)).toContainText('Persist me');
    const photo = after.document.notes.find((n) => n.kind === 'image')!;
    await expect(page.getByTestId(`note-${photo.id}`).locator('img')).toBeVisible();
    await expect(page.locator('[data-testid^="string-hit-"]')).toHaveCount(after.document.connections.length);
    expect(errors).toEqual([]);
  });

  test('E08 export, replace with empty board, import restores document and camera', async ({ page }) => {
    const errors = collectErrors(page);
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    await addTextCard(page);
    const exported = await getState(page);

    const downloadPromise = page.waitForEvent('download');
    await openBoardMenuItem(page, 'Export board file');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const path = await download.path();
    const file = JSON.parse(await readFile(path, 'utf8'));
    expect(file).toMatchObject({ format: 'pinboard', version: 1 });
    expect(file.document).toEqual(exported.document);

    await openBoardMenuItem(page, /New empty board/);
    await page.getByRole('button', { name: 'Replace with empty board' }).click();
    await expect.poll(async () => (await getState(page)).document.notes.length).toBe(0);

    const chooser = page.waitForEvent('filechooser');
    await openBoardMenuItem(page, /Import board file/);
    await (await chooser).setFiles(path);
    await expect.poll(async () => (await getState(page)).document.notes.length).toBe(exported.document.notes.length);
    const imported = await getState(page);
    expect(imported.document).toEqual(exported.document);
    expect(imported.ui.camera).toEqual(file.camera);
    expect(imported.history).toEqual({ past: 0, future: 0 });
    await waitSaved(page);
    expect(errors).toEqual([]);
  });

  test('E09 invalid imports show an error and change nothing', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Show the demo' }).click();
    await waitSaved(page);
    const before = await getState(page);
    const storedBefore = await readStoredRecord(page);
    const valid = { format: 'pinboard', version: 1, document: before.document, camera: before.ui.camera };
    const [n0, n1] = before.document.notes;

    const cases: Array<[string, string]> = [
      ['malformed', '{"format": "pinboard", "version": 1, '],
      ['future-version', JSON.stringify({ ...valid, version: 2 })],
      [
        'missing-endpoint',
        JSON.stringify({
          ...valid,
          document: { ...valid.document, connections: [{ id: 'x', from: n0!.id, to: 'nope', color: '#B52C39', width: 1.5, slack: 0.25 }] },
        }),
      ],
      [
        'duplicate-link',
        JSON.stringify({
          ...valid,
          document: {
            ...valid.document,
            connections: [
              { id: 'x1', from: n0!.id, to: n1!.id, color: '#B52C39', width: 1.5, slack: 0.25 },
              { id: 'x2', from: n1!.id, to: n0!.id, color: '#B52C39', width: 1.5, slack: 0.25 },
            ],
          },
        }),
      ],
      [
        'invalid-color',
        JSON.stringify({
          ...valid,
          document: { ...valid.document, notes: [{ ...n0, paperColor: 'url(javascript:alert(1))' }, ...valid.document.notes.slice(1)] },
        }),
      ],
    ];

    for (const [name, content] of cases) {
      await page.getByTestId('import-input').setInputFiles({
        name: `${name}.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(content, 'utf8'),
      });
      await expect(page.locator('.toast--error').last(), name).toBeVisible();
      const now = await getState(page);
      expect(now.document, name).toEqual(before.document);
      expect(now.ui.camera, name).toEqual(before.ui.camera);
      await page.locator('.toast__close').first().click();
    }
    await page.waitForTimeout(600);
    expect(await readStoredRecord(page)).toEqual(storedBefore);
  });

  test('E10 write failure is visible, export stays available, then recovers', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __failWrites?: boolean };
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
        if (w.__failWrites) throw new DOMException('Simulated quota failure', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await openApp(page);
    await waitSaved(page);
    await page.evaluate(() => {
      (window as unknown as { __failWrites?: boolean }).__failWrites = true;
    });
    await addTextCard(page);
    const status = page.getByTestId('save-status');
    await expect(status).toContainText('Not saved', { timeout: 10_000 });
    await expect(status).not.toContainText('Saved on this device');
    await expect(page.getByRole('button', { name: 'Export a backup' })).toBeVisible();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export a backup' }).click();
    expect((await download).suggestedFilename()).toMatch(/\.json$/);

    await page.evaluate(() => {
      (window as unknown as { __failWrites?: boolean }).__failWrites = false;
    });
    await addTextCard(page);
    await waitSaved(page);
    const stored = (await readStoredRecord(page)) as { document: { notes: unknown[] } };
    expect(stored.document.notes).toHaveLength(2);
  });

  test('E10 corrupt stored record is never overwritten during load failure', async ({ page }) => {
    await openApp(page);
    await waitSaved(page);
    const corrupt = { format: 'pinboard', version: 1, document: 'not a board', camera: { x: 0, y: 0, zoom: 1 } };
    await writeStoredRecord(page, corrupt);
    await page.reload();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    expect(await readStoredRecord(page)).toEqual(corrupt);

    await page.getByRole('button', { name: 'Continue without saving' }).click();
    await expect(page.getByTestId('viewport')).toBeVisible();
    await addTextCard(page);
    await expect(page.getByTestId('save-status')).toContainText('Saving is off');
    await page.waitForTimeout(800);
    expect(await readStoredRecord(page)).toEqual(corrupt);
  });
});
