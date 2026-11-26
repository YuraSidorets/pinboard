/**
 * Shared public model. Normative source: docs/02-architecture-contract.md §3, §5, §7.
 * Changing anything here is a contract change and needs coordinator approval.
 */
import type { ReactNode } from 'react';

export type NoteId = string;
export type ConnectionId = string;
/** Validated `#RRGGBB`, case insensitive. */
export type HexColor = string;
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
  kind: 'image';
  image: ImageAsset;
  caption: string;
};
export type Note = TextNote | ImageNote;

export interface Connection {
  id: ConnectionId;
  from: NoteId;
  to: NoteId;
  color: HexColor;
  /** World px. */
  width: number;
  /** 0..1 */
  slack: number;
}

export interface BoardDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  appearance: Appearance;
  /** Back to front; later notes have higher stacking order. */
  notes: Note[];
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
  /**
   * Transient move or resize preview. A move sets x/y only. A direct resize
   * also sets width/height (approved P1 extension, see docs/06-foundation-notes.md).
   */
  dragPreview: { noteId: NoteId; x: number; y: number; width?: number; height?: number } | null;
  editingNoteId: NoteId | null;
}

export type Result<T = void> = { ok: true; value: T } | { ok: false; error: string };

export type NotePatch = Partial<{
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
  text: string;
  caption: string;
}>;
export type ConnectionPatch = Partial<Pick<Connection, 'color' | 'width' | 'slack'>>;
export type AppearancePatch = Partial<Omit<Appearance, 'surfaceColors'>>;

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

// ---------------------------------------------------------------------------
// Geometry helper types (§6)
// ---------------------------------------------------------------------------

export type Rect = { left: number; top: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

// ---------------------------------------------------------------------------
// Feature interfaces (§7)
// ---------------------------------------------------------------------------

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

export interface ControlsProps {
  storage: PersistencePort;
}
