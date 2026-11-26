# 05. Acceptance and verification checklist

## Automated unit/component gates

| ID | Check | Area |
|---|---|---|
| T01 | Round-trip world/client coordinates at several zooms and nonzero viewport offset; cursor anchor preserved when clamped | Core / viewport |
| T02 | Rotation uses fastener pivot; fit includes rotated corners; drag preview produces identical pin coordinates in notes and strings | Core / notes / strings |
| T03 | Note CRUD, validation, default colors, note ordering, cascade deletion, undo/redo, no-op and preview history behavior | Core |
| T04 | Connect draft, self-link rejection, duplicate undirected pair rejection, valid link creation and tool switch cancel | Core / strings |
| T05 | Mouse pan, zoom clamp, background click, pointer cancel, chrome/editor event exclusion | Viewport |
| T06 | Note and pin interaction, text/caption commit/cancel, drag commits once, movement at non-unit zoom | Notes |
| T07 | Yarn endpoints during movement/resizing, straight/sag geometry, correct hit width, selection, draft | Strings |
| T08 | Material tint, world-anchored tile offset for negative translations, stable switch; auto fastener resolution | Materials / core / notes |
| T09 | Inspector controls call correct actions, invalid numeric inputs cannot mutate document, shortcuts ignore editors, board replacement confirmation | Controls |
| T10 | Save/load, write ordering, debounce, validation failure isolation, embedded image limits, export/import round trip, quota/failure handling | Persistence |

## Integrated Playwright scenarios

Run in Chromium against real application, not only stubbed components. Use deterministic sample data, accessible control labels and stable test IDs when necessary. Use real IndexedDB for end-to-end persistence.

| ID | Scenario | Required outcome |
|---|---|---|
| E01 | Start empty, create two notes, edit both, drag and rotate one, create link | Paper, pins and yarn visible; text retained; coordinates and string endpoints correct |
| E02 | Zoom at an off-center cursor, pan, drag a note at 200%, then fit | Cursor's world point stays fixed; drag delta correct; fit shows rotated cards with UI padding |
| E03 | Switch to magnetic, change board tint, paper, text, fastener and yarn color | Automatic fasteners change; all geometry and links preserved; custom cork tint restored when switching back |
| E04 | Connect notes, move one repeatedly, resize, adjust string slack and delete | Live geometry follows; slack and width update; undo restores connection |
| E05 | Delete a linked note, undo, redo, then undo and make a new change | Incident strings removed/restored together; redo clears after new commit; camera unchanged |
| E06 | Upload a small valid local image and add caption; connect to text note | Image and caption render and persist; note is editable and linked |
| E07 | Save after document and camera change, reload | Document, colors, images, connections and camera restored; no stale preview or history |
| E08 | Export JSON, replace with empty board, import saved JSON | Round trip preserves complete document and camera; history reset |
| E09 | Import malformed, future-version, missing-endpoint, duplicate-link and invalid-color documents | Clear error; original board unchanged; no corrupted save |
| E10 | Simulate storage failure and recovery | Meaningful status; no false saved indicator; export available after hydrated write error; no overwrite of corrupt record during load failure |
| E11 | Edit textarea, press undo/redo, Space and Delete; interact with inspector | Native editing behavior, no accidental board motion or deletion; global shortcuts work after blur |
| E12 | Middle/Space/hand drag beginning on note or yarn; click blank surface; Escape in connect mode | Exactly one gesture owner; no unwanted card drag or link; pending interaction cleared |
| E13 | Load demo board at 1280×720 and 1440×900; switch material and zoom | Workspace usable, toolbar accessible, inspector dismissible; visual quality checklist satisfied |
| E14 | Generate 200 text notes and 400 valid connections; pan, zoom and drag | Record environment, interaction timings and visible responsiveness; no errors, freezes or incorrect endpoints |
| E15 | Serve production build at subpath | Bundled assets and interactions load; no required remote resource calls |

Where browser automation cannot reproduce a platform-specific storage or interaction error, document the closest tested behavior and perform a focused manual or injected-failure test. Do not label an unrun scenario passed.

## Manual visual gate

- Cork grain is visible at normal zoom, not a flat brown fill or conspicuous tiling.
- Magnetic mode reads as enamel/metal and uses round magnets for automatic fasteners.
- Paper surface, edges, pin highlight, magnet bevel and shadows look coherent.
- Strings visibly meet pin centers and stay attached during drag, resize and zoom.
- Selection/preview feedback is visible; no large UI obscures the board.
- Text and color controls are readable; keyboard navigation reaches primary actions.
- No flicker, unintended pointer capture, accidental browser scrolling or console errors during representative workflow.
- Inspect at 100% and 200% zoom; capture cork and magnetic screenshots with the same board content.

## Release report format

Record commit, environment (OS, browser, viewport, relevant hardware), commands with exit outcomes, automated counts, manual checks, screenshot paths, performance observations and unresolved defects. Do not include invented benchmark numbers. A production build alone is insufficient proof of the user workflow.
