import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { expect, test } from '@playwright/test';
import type { BoardDocument, Connection, TextNote } from '../../src/core/types';
import { center, collectErrors, expectNear, getState, loadDocument, openApp, openBoardMenuItem, setCamera, stringEnds } from './helpers';

const EVIDENCE = 'evidence';

test.describe('visual evidence and workload', () => {
  for (const size of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
  ]) {
    test(`E13 demo board at ${size.width}x${size.height}`, async ({ page }) => {
      const errors = collectErrors(page);
      await mkdir(`${EVIDENCE}/screenshots`, { recursive: true });
      const tag = `${size.width}x${size.height}`;
      await page.setViewportSize(size);
      await openApp(page);
      await page.getByRole('button', { name: 'Show the demo' }).click();
      await page.waitForTimeout(300);
      await page.locator('.toast__close').first().click();

      // Toolbar reachable and within the window.
      for (const id of ['toolbar', 'zoombar', 'board-bar', 'save-status']) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box.y + box.height).toBeLessThanOrEqual(size.height);
      }
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-cork-fit.jpg`, type: 'jpeg', quality: 82 });
      await page.getByRole('button', { name: 'Reset zoom to 100%' }).click();
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-cork-100.jpg`, type: 'jpeg', quality: 82 });

      // Close zoom on a pin and its yarn.
      const s = await getState(page);
      const n = s.document.notes[0]!;
      const pin = { x: n.x + n.width * n.anchor.u, y: n.y + n.height * n.anchor.v };
      await setCamera(page, { x: size.width / 2 - pin.x * 2, y: size.height / 2 - pin.y * 2, zoom: 2 });
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-cork-200.jpg`, type: 'jpeg', quality: 82 });

      // Selected note inspector (dismissible).
      await page.getByRole('button', { name: 'Fit all cards' }).click();
      // Click away from the yarn that crosses this card.
      await page.getByTestId(`note-${n.id}`).click({ position: { x: 30, y: 110 } });
      await expect(page.getByTestId('note-inspector')).toBeVisible();
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-inspector.jpg`, type: 'jpeg', quality: 82 });
      await page.getByRole('button', { name: /^Close/ }).first().click();
      await expect(page.getByTestId('note-inspector')).toHaveCount(0);

      // Active connection preview.
      await page.getByRole('button', { name: /^Connect/ }).click();
      await page.getByTestId(`note-${s.document.notes[4]!.id}`).click();
      const target = await center(page, `note-${s.document.notes[3]!.id}`);
      await page.mouse.move(target.x + 30, target.y - 40, { steps: 5 });
      await expect(page.getByTestId('string-draft')).toHaveCount(1);
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-connect-preview.jpg`, type: 'jpeg', quality: 82 });
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Select/ }).click();

      // Magnetic with the same content, at fit and 200%.
      await openBoardMenuItem(page, 'Board settings');
      await page.getByTestId('board-settings').getByRole('button', { name: /magnetic/i }).click();
      await page.getByRole('button', { name: 'Close board settings' }).click();
      await page.getByRole('button', { name: 'Fit all cards' }).click();
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-magnetic-fit.jpg`, type: 'jpeg', quality: 82 });
      await setCamera(page, { x: size.width / 2 - pin.x * 2, y: size.height / 2 - pin.y * 2, zoom: 2 });
      await page.screenshot({ path: `${EVIDENCE}/screenshots/${tag}-magnetic-200.jpg`, type: 'jpeg', quality: 82 });

      // Zoom extremes stay usable.
      await setCamera(page, { x: size.width / 2, y: size.height / 2, zoom: 0.1 });
      await setCamera(page, { x: 0, y: 0, zoom: 4 });
      await expect(page.getByTestId('toolbar')).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('E14 workload: 200 text notes and 400 connections', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await openApp(page);

    const notes: TextNote[] = [];
    for (let i = 0; i < 200; i++) {
      const col = i % 20;
      const row = Math.floor(i / 20);
      notes.push({
        id: `w${i}`,
        kind: 'text',
        x: col * 300,
        y: row * 230,
        width: 240,
        height: 160,
        rotationDeg: ((i * 37) % 9) - 4,
        anchor: { u: 0.5, v: 0.08 },
        paperStyle: (['paper', 'sticky', 'index'] as const)[i % 3]!,
        paperColor: i % 3 === 1 ? '#FCE98B' : '#FFF4D6',
        textColor: '#292724',
        fastener: { kind: 'auto', color: '#B72E36' },
        text: `Note ${i}\nWorkload card`,
      });
    }
    const connections: Connection[] = [];
    const seen = new Set<string>();
    let k = 0;
    while (connections.length < 400) {
      const a = k % 200;
      const b = (a + 1 + ((k * 7) % 23)) % 200;
      k++;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      connections.push({ id: `c${connections.length}`, from: `w${a}`, to: `w${b}`, color: '#B52C39', width: 1.5, slack: 0.25 });
    }
    const doc: BoardDocument = {
      schemaVersion: 1,
      id: 'workload',
      name: 'Workload 200/400',
      appearance: {
        material: 'cork',
        surfaceColors: { cork: '#B68A56', magnetic: '#E5E7E8' },
        defaultPaperColor: '#FFF4D6',
        defaultTextColor: '#292724',
        defaultFastenerColor: '#B72E36',
        defaultStringColor: '#B52C39',
      },
      notes,
      connections,
    };

    await page.evaluate(() => {
      const w = window as unknown as { __longTasks: number[] };
      w.__longTasks = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__longTasks.push(e.duration);
      }).observe({ type: 'longtask', buffered: false });
    });

    const t0 = Date.now();
    await loadDocument(page, doc, { x: 40, y: 80, zoom: 0.25 });
    await expect(page.locator('[data-testid^="note-w"]')).toHaveCount(200);
    await expect(page.locator('[data-testid^="string-hit-c"]')).toHaveCount(400);
    const loadMs = Date.now() - t0;

    // Wheel zoom: 20 steps in and out around the cursor.
    const t1 = Date.now();
    await page.mouse.move(700, 450);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -120);
    for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 120);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const zoomMs = Date.now() - t1;

    // Pan: 40 pointer moves on blank surface.
    await setCamera(page, { x: 40, y: 80, zoom: 0.6 });
    const t2 = Date.now();
    await page.mouse.move(1300, 860);
    await page.mouse.down();
    await page.mouse.move(900, 600, { steps: 40 });
    await page.mouse.up();
    const panMs = Date.now() - t2;

    // Drag a linked note: 40 pointer moves.
    await setCamera(page, { x: 200, y: 200, zoom: 1 });
    const dragged = connections[0]!.from;
    const c = await center(page, `note-${dragged}`);
    const t3 = Date.now();
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 200, c.y + 120, { steps: 40 });
    await page.mouse.up();
    const dragMs = Date.now() - t3;
    const s = await getState(page);
    expect(s.history.past).toBe(1);
    for (const conn of connections.filter((x) => x.from === dragged || x.to === dragged)) {
      const ends = await stringEnds(page, conn.id);
      expectNear(ends.start, await center(page, `fastener-${conn.from}`), 2);
      expectNear(ends.end, await center(page, `fastener-${conn.to}`), 2);
    }

    const longTasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
    const result = {
      environment: {
        os: `${os.type()} ${os.release()}`,
        cpu: os.cpus()[0]?.model ?? 'unknown',
        cores: os.cpus().length,
        memoryGiB: Math.round(os.totalmem() / 2 ** 30),
        browser: `Chromium ${page.context().browser()?.version() ?? ''} (Playwright, headless)`,
        viewport: page.viewportSize(),
        server: 'Vite dev server (unminified, React development build)',
      },
      workload: { notes: 200, connections: 400 },
      timingsMs: { loadAndRender: loadMs, wheelZoom20Events: zoomMs, pan40Moves: panMs, drag40Moves: dragMs },
      longTasks: { count: longTasks.length, maxMs: Math.round(Math.max(0, ...longTasks)), totalMs: Math.round(longTasks.reduce((a, b) => a + b, 0)) },
    };
    await mkdir(EVIDENCE, { recursive: true });
    await writeFile(`${EVIDENCE}/perf-e14.json`, JSON.stringify(result, null, 2));
    await page.screenshot({ path: `${EVIDENCE}/screenshots/workload-200-400.jpg`, type: 'jpeg', quality: 82 });
    expect(errors).toEqual([]);
  });
});
