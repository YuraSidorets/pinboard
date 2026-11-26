# 02. Architecture and shared implementation contract

**Status:** Implemented. This document describes the shared types, public interfaces, coordinates and state rules that the code follows. Change it together with the code.

## 1. Architecture

Single-page React + TypeScript application, built with Vite. Zustand holds a single immutable document and transient UI state. DOM/CSS renders note bodies and fasteners; one SVG layer renders strings. IndexedDB stores a self-contained snapshot. No backend.

```text
App (composition and startup)
└── Viewport (provides coordinate context and gesture routing)
    ├── MaterialSurface     [untransformed screen layer; world-aligned texture]
    ├── NotesLayer          [world transform; paper and photos]
    ├── StringsLayer        [screen-sized SVG; camera applied to <g>]
    ├── FastenersLayer      [world transform; pins and magnets]
    └── Controls            [untransformed floating UI]

             ┌─────────────── core store ───────────────┐
             │ committed document + history + UI state │
             └───────────────────┬─────────────────────┘
                                 │ snapshots / restore
                          usePersistence
                                 │
                              IndexedDB
```

Layer order is deliberate: yarn crosses paper, while pin caps appear above yarn. Global fastener layering is a simple 2.5D approximation; overlapping notes do not require physically exact occlusion in P0.

## 2. Modules and public entry points

| Path | Area | Public entry point |
|---|---|---|
| `src/core/` | Shared core | Types, store, geometry, defaults, viewport context |
| `src/app/`, `src/main.tsx`, `src/styles/`, root config, manifests | App shell | Composition, base styles, test configuration |
| `src/features/viewport/` | Canvas and camera | `Viewport` |
| `src/features/notes/` | Notes and fasteners | `NotesLayer`, `FastenersLayer` |
| `src/features/strings/` | String connections | `StringsLayer` |
| `src/features/materials/` | Board surfaces | `MaterialSurface` |
| `src/features/controls/` | Toolbar and inspector | `Controls` |
| `src/features/persistence/` | Local storage and files | `usePersistence` |
| `tests/e2e/` | Browser tests | Cross-feature browser tests |

Every feature exports its public API from `index.ts`. Feature-specific CSS, local assets, tests and helpers stay in the feature directory. No feature imports another feature. Shared core imports no feature. The app composes features. Use relative imports or the single `@/` alias, consistently.

The shared core modules are `src/core/types.ts`, `defaults.ts`, `geometry.ts`, `store.ts`, `viewport-context.ts` and `index.ts`. Core can add helper files without changing the public contracts.

## 3. Data model

The following declarations specify the shared public model. Use `string` IDs generated with `crypto.randomUUID()` for new records. Persist only the document and camera; UI state and history are session-local.

```ts
export type NoteId = string;
export type ConnectionId = string;
export type HexColor = string; // validated #RRGGBB, case insensitive
export type Material = 'cork' | 'magnetic';
export type FastenerKind = 'auto' | 'pin' | 'magnet';
export type PaperStyle = 'paper' | 'sticky' | 'index' | 'photo';
export type Tool = 'select' | 'pan' | 'connect';
export type Vec2 = { x: number; y: number };
export type Camera = { x: number; y: number; zoom: number };
export type Anchor = { u: number; v: number };
export type Fastener = { kind: FastenerKind; color: HexColor };
export type ImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type ImageAsset = { dataUrl: string; mime: ImageMime; alt: string };

export interface Appearance {
  material: Material;
  surfaceColors: Record<Material, HexColor>;
  defaultPaperColor: HexColor;
  defaultTextColor: HexColor;
  defaultFastenerColor: HexColor;
  defaultStringColor: HexColor;
}

export interface NoteBase {
  id: NoteId;
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg: number;
  anchor: Anchor;
  paperStyle: PaperStyle;
  paperColor: HexColor;
  textColor: HexColor;
  fastener: Fastener;
}
export type TextNote = NoteBase & { kind: 'text'; text: string };
export type ImageNote = NoteBase & {
  kind: 'image'; image: ImageAsset; caption: string;
};
export type Note = TextNote | ImageNote;

export interface Connection {
  id: ConnectionId;
  from: NoteId;
  to: NoteId;
  color: HexColor;
  width: number; // world px
  slack: number; // 0..1
}

export interface BoardDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  appearance: Appearance;
  notes: Note[]; // back to front; later notes have higher stacking order
  connections: Connection[];
}

export interface BoardFile {
  format: 'pinboard';
  version: 1;
  document: BoardDocument;
  camera: Camera;
}

export type Selection =
  | { kind: 'note'; id: NoteId }
  | { kind: 'connection'; id: ConnectionId }
  | null;

export interface UIState {
  camera: Camera;
  tool: Tool;
  selection: Selection;
  connectFromId: NoteId | null;
  pointerWorld: Vec2 | null;
  dragPreview: { noteId: NoteId; x: number; y: number; width?: number; height?: number } | null;
  editingNoteId: NoteId | null;
}

export type Result<T = void> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export type NotePatch = Partial<{
  x: number; y: number; width: number; height: number;
  rotationDeg: number; anchor: Anchor; paperStyle: PaperStyle;
  paperColor: HexColor; textColor: HexColor; fastener: Fastener;
  text: string; caption: string;
}>;
export type ConnectionPatch = Partial<Pick<Connection, 'color' | 'width' | 'slack'>>;
export type AppearancePatch = Partial<Omit<Appearance, 'surfaceColors'>>;
```

Defaults: initial camera `{x:0,y:0,zoom:1}`; paper `#FFF4D6`, text `#292724`, pin `#B72E36`, string `#B52C39`; cork `#B68A56`, magnetic `#E5E7E8`. New text notes are 240×160; new photo cards are 260×240; `rotationDeg=0`; `anchor={u:0.5,v:0.08}`; automatic fastener; new strings width `1.5`, slack `0.25`. Text notes default to `paper`, photos to `photo`. Defaults can be changed from the UI. New notes copy defaults rather than deriving their color dynamically.

## 4. Invariants and limits

- IDs unique across notes and across connections; connection endpoints must exist. Undirected pair unique, no self-links. A note deletion removes all incident connections in the same command.
- All numbers finite. Coordinates within ±1,000,000 world px; dimensions 80–1200 world px; `rotationDeg` normalized to [-180,180); anchor components in [0,1]; zoom in [0.1,4]; camera translations bounded to ±10,000,000 CSS px for imported snapshots. Runtime commands clamp or reject values rather than corrupt state.
- Color fields are six-digit hexadecimal strings; no arbitrary CSS injection. All enum values must match the model. Text only supports `paper`, `sticky`, `index`; images support `photo`, `paper`, `index`. Ignore unsupported property changes only by returning a clear error; never silently transform note kinds.
- Text and photo caption are plain text, at most 10,000 and 2,000 characters respectively. Board name 1–120 characters. Preserve line breaks. React renders escaped text, never imported HTML.
- String width 0.5–4 world px; slack 0–1. Text and images share the same geometry and connection model.
- P0 safety limits: up to 1,000 notes and 2,000 connections; 5 MiB decoded image size per note and 20 MiB total decoded image data per document; 32 MiB maximum JSON import size. No SVG, HTML, remote URLs, arbitrary MIME types or generic attachments. These are MVP limits, not performance guarantees.
- Unknown file versions fail safely. Unknown extra fields may be ignored when reconstructing a validated v1 object; never spread arbitrary imported fields into DOM props or store methods.
- Use immutable document updates and structurally shared history; never deep-clone the entire image collection for each command.

## 5. Store contract

Use Zustand through `useBoardStore`, accessible as a React hook and with `useBoardStore.getState()` for tests, pointer handlers and persistence. Expose stable actions. Feature code uses selectors; do not subscribe to the entire store except in deliberately scoped test fixtures.

```ts
export interface BoardActions {
  setCamera(camera: Camera): void;
  setTool(tool: Tool): void;
  select(selection: Selection): void;
  setPointerWorld(point: Vec2 | null): void;
  setDragPreview(preview: UIState['dragPreview']): void;
  commitDrag(): Result;
  setEditingNote(id: NoteId | null): void;
  cancelInteraction(): void;
  chooseConnectEndpoint(id: NoteId): Result<ConnectionId | null>;
  addTextNote(center: Vec2): Result<NoteId>;
  addImageNote(center: Vec2, image: ImageAsset): Result<NoteId>;
  updateNote(id: NoteId, patch: NotePatch): Result;
  bringToFront(id: NoteId): Result;
  updateConnection(id: ConnectionId, patch: ConnectionPatch): Result;
  removeSelected(): Result;
  updateAppearance(patch: AppearancePatch): Result;
  setSurfaceColor(material: Material, color: HexColor): Result;
  renameBoard(name: string): Result;
  undo(): void;
  redo(): void;
  replaceDocument(document: BoardDocument, camera: Camera): void;
}

export interface BoardState {
  document: BoardDocument;
  ui: UIState;
  history: { past: BoardDocument[]; future: BoardDocument[] };
  actions: BoardActions;
}
```

Semantics:

- `addTextNote` and `addImageNote` place the note's center at the supplied world point and select it; initialize text and caption empty. `updateNote` changes only the supplied valid fields; invalid input returns an error with no document mutation.
- `commitDrag` applies current preview x/y as one undoable command and clears preview. Preview is never persisted or added to history. A no-op drag creates no history entry.
- `chooseConnectEndpoint` in connect mode first records the source and returns `{ok:true,value:null}`. Second valid click creates and selects the link, clears source and keeps connect mode active. Duplicate/self-link returns a descriptive error and preserves the first source so another target can be selected.
- `cancelInteraction` clears transient connection, pointer, drag and editing state without committing; `setTool` cancels the previous interaction. Components must release pointer capture if their gesture is canceled by shared state.
- `removeSelected` deletes a selected note plus incident links, or a selected link. Selection clears on success. `bringToFront` reorders notes and is undoable, not implicit on click.
- Commit one history snapshot for each meaningful document mutation. New commits clear redo. Keep up to 50 past snapshots. Undo/redo restore only document state, clear transient gestures and invalidate stale selection; preserve camera and current tool. No-op updates do not enter history.
- `replaceDocument` accepts a trusted, already validated document (persistence import validates first). Replace document and camera, clear undo/redo and transient UI, set tool select. New and demo boards are trusted core fixtures. Use `makeEmptyBoard()` and `makeDemoBoard()` from core. Demo uses bundled/embedded original image assets only.
- A document reference changes only on a committed edit or replace. Camera reference changes only on actual camera change. Persistence watches those two references rather than every UI change.

Error feedback is transient. Core supplies a tiny `notify(message: string, kind?: 'info' | 'error')` API in core with a stable subscription or store selector and a toast host in the controls. Features show returned errors using this API. Do not store notification state in the document.

## 6. Geometry and coordinate conventions

World units are CSS pixels at 100% zoom. Camera `{x,y}` is translation in **viewport-local CSS pixels**, not world pixels. World axes: +x right, +y down. The viewport's client rect is obtained from its element.

```text
viewportX = worldX * zoom + camera.x
viewportY = worldY * zoom + camera.y
worldX = (clientX - rect.left - camera.x) / zoom
worldY = (clientY - rect.top - camera.y) / zoom
```

Cursor-centered zoom: compute world point under cursor using old camera, clamp next zoom, then set `camera.x = localX - worldX * nextZoom` and the corresponding y. Use the actual clamped zoom. Pan adds screen-pixel deltas to translation. Notes have unrotated top-left `x,y`, positive clockwise CSS rotation, and rotate around the fastener anchor rather than their center. Thus the fastener world position is invariant under rotation:

```text
pinX = effectiveNote.x + note.width * note.anchor.u
pinY = effectiveNote.y + note.height * note.anchor.v
```

Resizing via inspector preserves top-left and normalized anchor; the pin and linked yarn move accordingly. Direct resize handles keep the opposite edge or corner fixed in rotated world space and preview through `dragPreview.width/height`. `effectiveNote` overlays transient drag x/y on the committed note, so the paper, pin and string follow the same coordinates during movement.

Core exports these shared pure helpers (and tests them):

```ts
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
export type Rect = { left: number; top: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };
export function clientToWorld(point: Vec2, rect: Rect, camera: Camera): Vec2;
export function worldToClient(point: Vec2, rect: Rect, camera: Camera): Vec2;
export function zoomAtClient(camera: Camera, point: Vec2, rect: Rect, zoom: number): Camera;
export function getEffectiveNote(note: Note, preview: UIState['dragPreview']): Note;
export function getPinWorld(note: Note): Vec2;
export function resolveFastener(kind: FastenerKind, material: Material): 'pin' | 'magnet';
export function fitCameraToNotes(notes: readonly Note[], size: { width: number; height: number }, insets: Insets): Camera;
```

`fitCameraToNotes` includes rotated note corners and padding. For an empty board return the initial camera; if the available inset rectangle is invalid, fall back to a small positive padding. Center the bounds in the usable rectangle and clamp zoom. `getEffectiveNote` returns the original reference for an unaffected note.

## 7. Feature interfaces

```ts
import type { ReactNode } from 'react';

export interface ViewportProps {
  background: ReactNode;
  notes: ReactNode;
  connections: ReactNode;
  fasteners: ReactNode;
  chrome: ReactNode;
}
export interface ViewportApi {
  getRect(): Rect;
  clientToWorld(point: Vec2): Vec2;
  worldToClient(point: Vec2): Vec2;
}
export function useViewportApi(): ViewportApi;

export type SaveStatus = 'loading' | 'pending' | 'saving' | 'saved' | 'error' | 'disabled';
export interface PersistencePort {
  hydrated: boolean;
  status: SaveStatus;
  message: string | null;
  exportBoard(): Promise<Result>;
  importBoard(file: File): Promise<Result>;
  prepareImage(file: File): Promise<Result<ImageAsset>>;
  retryLoad(): Promise<void>;
  continueWithoutStorage(): void;
}
export interface ControlsProps { storage: PersistencePort; }
```

Core implements the viewport context and `useViewportApi`, including a provider usable in test fixtures. The viewport feature owns the real provider instance. Coordinates use the latest camera and fresh DOM rect; avoid stale closures in active gestures.

Public feature components:

- `Viewport(props: ViewportProps)`, reads camera/tool from core, renders named slots within the provider.
- `NotesLayer()` and `FastenersLayer()`, read document/preview/selection from core, use viewport context for drags.
- `StringsLayer()`, reads document/preview/camera/draft from core; renders a viewport-sized SVG with camera transform applied to a group.
- `MaterialSurface()`, reads appearance/camera from core; fills its screen layer, draws repeatable world-aligned texture.
- `Controls(props: ControlsProps)`, reads store, calls shared commands, viewport context and the injected persistence port.
- `usePersistence(): PersistencePort`, owns hydration, autosave, JSON file I/O and image preparation; root calls it once.

Illustrative app composition:

```tsx
<Viewport
  background={<MaterialSurface />}
  notes={<NotesLayer />}
  connections={<StringsLayer />}
  fasteners={<FastenersLayer />}
  chrome={<Controls storage={storage} />}
/>
```

Root gates editing until hydration succeeds or the user explicitly continues without storage. Load errors show Retry and Continue without saving; do not overwrite unreadable data. After successful hydration, write failures remain visible and export remains usable.

## 8. Pointer and keyboard ownership

| Input | Owner and behavior |
|---|---|
| Wheel on board | Viewport; cursor-centered zoom; prevent page scroll only inside board, outside UI/editor regions |
| Middle button, Space+primary, hand tool primary | Viewport capture phase; claim pan even when pointer starts on a note or string; never claim controls or an active text editor |
| Primary pointer on empty surface | Viewport; pan after 4 CSS px threshold, otherwise clear selection and pending connection |
| Primary pointer on card or fastener | Notes; select/drag in select mode, choose endpoint in connect mode. Use pointer capture, 4 CSS px threshold and world coordinates |
| Primary pointer on string | Strings; select in select mode only |
| Pointer movement during connect mode | Viewport capture listener updates pointer world position for draft; no history changes |
| Text editing | Notes; Enter/double-click opens editor, blur commits, Escape cancels. Ctrl/Cmd+Enter commits. Native input undo/redo remains native |
| Global tool shortcuts, undo/redo, delete, Escape, fit/reset zoom | Controls; ignore editable targets and active dialogs; Space modifier belongs to viewport |

Mark interactive note/pin/string surfaces `data-board-interactive`; mark toolbar, inspector, dialogs and native inputs `data-board-ui` or `data-board-editor`. Use `closest()` in viewport to route events; do not rely on exact event targets. Do not start two gestures from one pointer event. Use pointer capture, release on cancel/up, handle `lostpointercapture`, blur and Escape. Restore `touch-action` and user selection appropriately. The app has no global browser-scroll prevention.

Viewport wrappers use `pointer-events:none` where transparent, with interactive descendants explicitly enabling pointer events. The notes and fasteners wrappers share exactly the same CSS transform `translate(xpx, ypx) scale(zoom)` with origin `0 0`. SVG overlay fills viewport, its root is pointer-transparent except string hit paths. The chrome layer is transparent except actual UI. Keep notes and pins visible outside the world wrapper's nominal bounds; the viewport itself clips the scene.

## 9. Rendering and persistence choices

String shape uses a quadratic Bézier, with downward sag in world coordinates: distance `d`, sag `min(96,0.22*d)*slack`, control point `(midX, midY+2*sag)`. Slack zero produces a straight line. A faint offset shadow and a narrow highlight may be layered without altering hit behavior. Use transparent hit strokes at least 12 CSS px wide (`max(width,12/zoom)` in world units); root pointer events must remain transparent. No simulation loop for P0.

Material uses local repeatable textures and tint; tile size and origin scale/translate with camera. Compute a stable modulo offset for negative coordinates. Shadows share a top-left light direction. Do not introduce giant raster assets or external asset URLs. Theme colors do not overwrite actual note or string colors.

Persistence uses database `pinboard-local`, version 1, object store `snapshots`, key `current`, storing a `BoardFile` structured clone. Image data is embedded for P0 simplicity and portable export. Validate file and image size, MIME, signature and shape. JPEG/PNG/WebP only. Autosave after 400 ms idle on document/camera changes, queue writes sequentially, never report saved until the newest requested snapshot is durable. Best-effort flush on `visibilitychange` hidden/pagehide; browser shutdown cannot guarantee completion. On load corruption retain original record until an explicit recovery action. Do not persist previews, selection, history or editor buffers.

Export uses UTF-8 JSON and a local Blob download with a sanitized filename. Import validates before calling `replaceDocument`, resets history, and schedules save. It must return a useful error on invalid data without mutating the active board. No cloud calls. No generic file attachments.

## 10. Testing and build

The repository defines npm scripts and strict compiler/lint settings. Feature tests live beside their implementation as `.test.ts`/`.test.tsx`. Vitest plus Testing Library for UI, a fake IndexedDB test adapter for storage, and Playwright Chromium for integrated browser behavior. Use real IndexedDB in browser tests. Feature tests may use core fixtures/provider and should not depend on another feature being implemented.

Static hosting must work at `/` and a repository subpath. Prefer Vite relative base (`./`) if compatible with the final static routing design. No runtime route fallback is required for the single-board MVP. Production bundle must not contain remote texture dependencies. Use local original/procedural assets and document provenance.
