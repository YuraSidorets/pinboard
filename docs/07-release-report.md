# 07. Release report (0.1.0)

This report lists the test results, the manual checks, the performance measurements and the known limits of Pinboard 0.1.0.

## Environment

- Windows 11 on a laptop with a 4-core, 8-thread CPU.
- Node 26 and npm 11.
- Chromium through Playwright 1.65, headless, 1440×900 unless a test sets another size.

## Commands and results

| Command | Result |
|---|---|
| `npm ci` | Exit 0. |
| `npm run check` | Exit 0. Strict TypeScript and ESLint with zero warnings. |
| `npm run test` | Exit 0. 20 files, 327 tests passed. |
| `npm run build` | Exit 0. |
| `npm run test:e2e` | Exit 0. 20 dev-server tests and 2 production tests passed. |

`npm run test:e2e` runs two Playwright configurations. `playwright.config.ts` runs E01 to E14, the resize tests and a smoke test against the Vite dev server. `playwright.prod.config.ts` builds the app and serves `dist/` with `scripts/serve-static.mjs` at `/pinboard/` and at `/` for E15.

## Acceptance matrix

Vitest files in `src/core` and in each feature directory cover the unit gates T01 to T10.

| ID | Status | Notes |
|---|---|---|
| E01 | Pass | `tests/e2e/workflow.spec.ts`. Yarn ends match pin centers within 1.5 px. |
| E02 | Pass | Cursor world point fixed within 0.01 world px. A drag at 200% moves 50×30 world px for 100×60 screen px. |
| E03 | Pass | Automatic fasteners switch pin to magnet and back. Geometry and links stay the same. The cork tint comes back. |
| E04 | Pass | Yarn follows during and after three drags and one resize. Slack and width update. Undo restores a deleted string. |
| E05 | Pass | Cascade delete, undo, redo. A new change clears redo. The camera does not change. |
| E06 | Pass | PNG upload, caption, link to a text note. The text note stays editable. |
| E07 | Pass | Reload restores the document, images, links and camera. No selection, preview or history. |
| E08 | Pass | Export, new empty board, import. The document and camera are equal. History is empty. |
| E09 | Pass | Malformed, future version, missing endpoint, duplicate link and invalid color. Each shows an error. The board and the stored record do not change. |
| E10 | Pass | Injected `QuotaExceededError`: status "Not saved", "Export a backup" works, then recovery. A corrupt stored record stays unchanged through Retry and through Continue without saving. |
| E11 | Pass | Native textarea undo, Space, Delete and Backspace change no board state. Global undo works after blur. |
| E12 | Pass | Middle, Space and hand drags on cards and yarn only pan. A blank click clears the selection. Escape clears a pending link. |
| E13 | Pass, with manual review | Screenshots at 1280×720 and 1440×900. The checks are listed below. |
| E14 | Pass, measured | 200 notes and 400 links render. Yarn ends stay on pins after a drag. No console errors. See the performance section. |
| E15 | Pass | The production build works at `/pinboard/` and at `/`. There are no requests to other hosts and no failed requests. The dev store hook is not in the build. |

The E10 storage failure is simulated in the browser. The test patches `IDBObjectStore.prototype.put` to throw. A real full disk was not tested.

## Manual visual review

The E13 screenshots were reviewed at full size.

- Cork grain is visible at 100% and 200%. No large repeat is visible.
- Magnetic mode reads as a light satin surface and uses disk magnets.
- Paper edges, the index card lines, the sticky note strip, the photo borders and the shadows share one top-left light.
- Yarn meets the pin centers. The automated tests also measure this.
- Selection, the connect source outline and the dashed connect preview are visible. The inspector closes.

## Performance observations

These numbers are wall time for Playwright input on the machine above. They are not frame rates.

| Measure | Dev server | Production build |
|---|---|---|
| 20 wheel zoom events | 3.2 s | 2.2 s (0.7 s with all board layers hidden) |
| 40 pan moves | 1.1 to 3.4 s | 0.76 s (0.69 s with all layers hidden) |
| 40 drag moves | 1.5 to 1.7 s | not measured |
| Long tasks over 50 ms | 18 to 28, max 278 ms | 0 or 1, max 58 ms |

During each browser test run, E14 writes the dev numbers to `evidence/perf-e14.json`. Panning and dragging stay responsive in the production build. Wheel zoom costs about 75 ms per event more than on an empty board. The cork texture, the 200 cards and the 400 yarn paths share this cost, because each zoom step draws them again at the new scale. No freeze was seen. This is the main performance limit of this release.

## Test hooks

`src/main.tsx` puts the store on `window.__pinboardStore` in development builds only. The Playwright tests read state through it. E15 makes sure that the production build does not contain it.

## Known limits

- Wheel zoom with 200 notes and 400 links is slower than panning. See the performance section.
- A two-finger trackpad scroll zooms, because the wheel maps to zoom. It does not pan.
- Fasteners are drawn above all cards. A pin of a card further back can show on top of a card that overlaps it.
- A yarn that crosses a card catches clicks along its 12 px hit stroke. To select the card, click another part of it.
- Load demo fits the camera to the demo, instead of using the initial camera.
- Saving on `pagehide` is best effort. A change made in the last 400 ms before the browser closes can be lost.
- At 10% zoom there is no simplified view. The text becomes very small.
