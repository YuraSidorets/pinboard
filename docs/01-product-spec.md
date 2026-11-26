# 01. Product specification

## Vision

A digital equivalent of the corkboard on a detective's wall or a designer's studio. Users should be able to arrange ideas spatially, build relationships with strings and customize the entire board's visual character. The product should still feel pleasant when the board contains nothing more than three notes.

## Primary use cases

- Brainstorm and connect software architecture ideas.
- Organize research, references, photographs and writing.
- Plan a project or tell a story visually without a rigid diagram format.
- Reopen a board later and continue exactly where the user left it.

## MVP requirements (P0)

| ID | Requirement | Observable behavior |
|---|---|---|
| P01 | Physical board | Cork and magnetic whiteboard surfaces; change material without losing any notes, positions or connections. Each material has its own customizable surface tint. |
| P02 | Infinite-feeling canvas | Pan freely in all directions, zoom from 10% to 400%, zoom around the cursor, reset to 100%, fit all notes. Mouse and trackpad supported. |
| P03 | Text notes | Add, select, drag, edit, rotate, resize through inspector fields, recolor, delete and bring to front. Plain paper, sticky note and index card styles. |
| P04 | Fasteners | Visible realistic pushpins and round magnets. Each note supports automatic or explicitly chosen fastener type and configurable fastener color. |
| P05 | Strings | Connect two note fasteners with thin red yarn by default. The string follows moved or resized notes. Select, recolor, adjust thickness and slack, and delete the connection. |
| P06 | Images | Add local JPEG, PNG or WebP images as photograph cards; optional editable caption. Same movement, customization and linking as text notes. |
| P07 | Customization | Board surface tint, note paper and text colors, fastener color, connection color, defaults for new notes and strings. Existing objects retain their explicit colors when defaults change. |
| P08 | Editing safety | Undo and redo committed document edits, including a note deletion and its incident connections. A drag creates one history entry. Zoom, pan and selection are not document edits. |
| P09 | Persistence | Save the board and camera locally using IndexedDB; restore after reload. Show meaningful save status and recoverable errors. |
| P10 | Portability | Export one self-contained JSON board file including images; validate and import it without damaging the active board on failure. |
| P11 | Controls | Minimal toolbar, contextual property inspector, keyboard shortcuts, clear selection, delete action and empty-state hint. |
| P12 | Visual quality | Visible texture, material-dependent fasteners, subtle paper details, consistent lighting, string shadows and readable content. No permanent heavy dashboard layout over the board. |

## Interaction model

The board is the primary workspace. It fills the window. The floating toolbar offers select, hand/pan, connect, add text, add photo, undo, redo and zoom. The property inspector appears for a selection; board settings can be opened independently. Import/export, board name, new board and demo actions are accessible from the board menu.

In select mode, drag a note or its pin to move it. Click an empty surface to clear selection; drag empty space to pan. Double-click a text note, or press Enter while its card is focused, to edit it. Photo captions can be edited the same way. The inspector edits color, dimensions, rotation, paper style and fastener settings. Provide clear labels and keyboard-accessible inputs.

In connect mode, click the first note or its fastener, then another. Show a thin preview from the first fastener to the pointer. Click another note to create the connection; stay in connect mode to make more links. Self-connections and duplicate undirected connections are rejected with clear feedback. Escape cancels the unfinished connection. Switching tools cancels an unfinished gesture.

Strings are attached to fastener centers. When the board changes from cork to magnetic, automatic fasteners change from pushpins to magnets. Manual overrides, colors, geometry and links remain intact. Cork and magnetic board colors are stored separately, so switching back restores the previous tint.

Wheel zooms around the cursor over the board. Middle-button drag, Space + drag and hand-tool drag pan. The toolbar provides equivalent zoom controls. Respect text input focus and native browser behavior outside the board.

## First launch and board lifecycle

- Start with one empty cork board if no local board exists.
- Include a small optional demo with text and photo cards, at least three connections and a varied but restrained physical layout. The demo must load only by explicit action and require confirmation if replacing a nonempty board.
- Offer a new empty board action with confirmation before replacing unsaved user content. The MVP stores one active board. Export allows users to keep multiple board files independently.
- Confirm replacement before importing over a nonempty board. A malformed file never clears existing state.
- Restore the last camera, but do not restore transient selection, editing state, drafts or undo history.

## Deferred (P1/P2)

P1: multiple boards and nested boards, felt/wood/chalkboard, tape and clips, direct resize/rotate handles, multi-select and group operations, search, markdown rendering, image drag-and-drop, image export, custom fonts, basic touch support, lighting controls, board templates.

P2: collaborative editing, cloud sync, access control, agent integration, real-time rope physics, animated paper deformation, full 3D board and advanced attachment types.

No server or login is required for P0. No literal infinite bitmap or giant fixed board dimensions. The canvas is an effectively unbounded coordinate plane; imported data is bounded for safety and numerical stability.

## Nonfunctional targets

- Desktop-first responsive UI, usable at 1280×720 and 1440×900. Touch-specific editing is deferred; mobile layout must degrade gracefully.
- Reference workload: 200 text notes and 400 connections. Pan/zoom and dragging must remain usable without long freezes or state corruption. Measure on the actual test environment; do not promise a frame rate without measurements.
- Static deployment under a subpath, including GitHub Pages.
- Zero runtime network requests for core behavior or bundled textures. No externally hosted image/font dependencies.
- Native controls where helpful, clear focus states, labeled buttons and visible selection. Honor reduced motion.
- A board file is private by default; it lives in the browser and in any user-exported file. Browser storage is not a permanent backup. Export is the backup mechanism.
