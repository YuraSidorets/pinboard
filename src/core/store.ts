/**
 * Single Zustand store: committed document + bounded history + transient UI.
 * Normative semantics: docs/02-architecture-contract.md §5.
 */
import { create } from 'zustand';
import {
  DEFAULT_ANCHOR,
  DEFAULT_CAMERA,
  DEFAULT_IMAGE_NOTE_SIZE,
  DEFAULT_STRING_SLACK,
  DEFAULT_STRING_WIDTH,
  DEFAULT_TEXT_NOTE_SIZE,
  LIMITS,
  makeEmptyBoard,
  newId,
} from './defaults';
import { clamp, normalizeRotation, sanitizeCamera } from './geometry';
import {
  allowedPaperStyles,
  isFastenerKind,
  isFiniteNumber,
  isHexColor,
  isImageMime,
  isMaterial,
  isPaperStyle,
  parseBase64DataUrl,
} from './validation';
import type {
  BoardActions,
  BoardDocument,
  BoardState,
  Camera,
  Connection,
  ImageAsset,
  ImageNote,
  Material,
  Note,
  NoteId,
  NotePatch,
  Result,
  Selection,
  TextNote,
  UIState,
  Vec2,
} from './types';

const ok = <T = void>(value: T): Result<T> => ({ ok: true, value });
const okVoid: Result = { ok: true, value: undefined };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function makeInitialUI(camera: Camera = DEFAULT_CAMERA): UIState {
  return {
    camera: { ...camera },
    tool: 'select',
    selection: null,
    connectFromId: null,
    pointerWorld: null,
    dragPreview: null,
    editingNoteId: null,
  };
}

const clampCoord = (v: number) => clamp(v, -LIMITS.coordinate, LIMITS.coordinate);
const clampDimension = (v: number) => clamp(v, LIMITS.minDimension, LIMITS.maxDimension);

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

function selectionExists(doc: BoardDocument, selection: Selection): boolean {
  if (!selection) return true;
  if (selection.kind === 'note') return doc.notes.some((n) => n.id === selection.id);
  return doc.connections.some((c) => c.id === selection.id);
}

/** Validate an image asset supplied at runtime (persistence prepares it). */
function checkImageAsset(image: ImageAsset): string | null {
  if (!image || typeof image !== 'object') return 'Image is missing.';
  if (!isImageMime(image.mime)) return 'Only JPEG, PNG or WebP images are supported.';
  if (typeof image.dataUrl !== 'string') return 'Image data is missing.';
  const parsed = parseBase64DataUrl(image.dataUrl);
  if (!parsed || parsed.mime !== image.mime) return 'Image data does not match its type.';
  const bytes = Math.floor((parsed.base64.length * 3) / 4);
  if (bytes > LIMITS.maxImageBytes) return 'Image is larger than 5 MiB.';
  if (typeof image.alt !== 'string') return 'Image description must be text.';
  return null;
}

/** Apply a validated patch. Returns the same note reference when nothing changes. */
function applyNotePatch(note: Note, patch: NotePatch): Result<Note> {
  const next: Record<string, unknown> = {};
  const p = patch as Record<string, unknown>;
  const has = (k: keyof NotePatch) => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined;

  for (const key of Object.keys(p)) {
    if (
      ![
        'x', 'y', 'width', 'height', 'rotationDeg', 'anchor', 'paperStyle',
        'paperColor', 'textColor', 'fastener', 'text', 'caption',
      ].includes(key)
    ) {
      return fail(`Unsupported note property "${key}".`);
    }
  }

  for (const k of ['x', 'y'] as const) {
    if (has(k)) {
      if (!isFiniteNumber(p[k])) return fail(`Position ${k} must be a finite number.`);
      next[k] = clampCoord(p[k] as number);
    }
  }
  for (const k of ['width', 'height'] as const) {
    if (has(k)) {
      const v = p[k];
      if (!isFiniteNumber(v)) return fail(`${k === 'width' ? 'Width' : 'Height'} must be a number.`);
      if (v < LIMITS.minDimension || v > LIMITS.maxDimension) {
        return fail(
          `${k === 'width' ? 'Width' : 'Height'} must be between ${LIMITS.minDimension} and ${LIMITS.maxDimension}.`,
        );
      }
      next[k] = v;
    }
  }
  if (has('rotationDeg')) {
    if (!isFiniteNumber(p.rotationDeg)) return fail('Rotation must be a finite number.');
    next.rotationDeg = normalizeRotation(p.rotationDeg as number);
  }
  if (has('anchor')) {
    const a = p.anchor as { u?: unknown; v?: unknown } | null;
    if (
      !a || typeof a !== 'object' ||
      !isFiniteNumber(a.u) || !isFiniteNumber(a.v) ||
      a.u < 0 || a.u > 1 || a.v < 0 || a.v > 1
    ) {
      return fail('Anchor must have u and v between 0 and 1.');
    }
    next.anchor = { u: a.u, v: a.v };
  }
  if (has('paperStyle')) {
    if (!isPaperStyle(p.paperStyle) || !allowedPaperStyles(note.kind).includes(p.paperStyle)) {
      return fail(`Paper style "${String(p.paperStyle)}" is not available for this card.`);
    }
    next.paperStyle = p.paperStyle;
  }
  for (const k of ['paperColor', 'textColor'] as const) {
    if (has(k)) {
      if (!isHexColor(p[k])) return fail('Colors must be six-digit hex values like #A1B2C3.');
      next[k] = p[k];
    }
  }
  if (has('fastener')) {
    const f = p.fastener as { kind?: unknown; color?: unknown } | null;
    if (!f || typeof f !== 'object' || !isFastenerKind(f.kind)) return fail('Unknown fastener type.');
    if (!isHexColor(f.color)) return fail('Colors must be six-digit hex values like #A1B2C3.');
    next.fastener = { kind: f.kind, color: f.color };
  }
  if (has('text')) {
    if (note.kind !== 'text') return fail('Photo cards have a caption, not text.');
    if (typeof p.text !== 'string') return fail('Text must be a string.');
    if (p.text.length > LIMITS.maxTextLength) return fail(`Text is limited to ${LIMITS.maxTextLength} characters.`);
    next.text = p.text;
  }
  if (has('caption')) {
    if (note.kind !== 'image') return fail('Only photo cards have a caption.');
    if (typeof p.caption !== 'string') return fail('Caption must be a string.');
    if (p.caption.length > LIMITS.maxCaptionLength) {
      return fail(`Caption is limited to ${LIMITS.maxCaptionLength} characters.`);
    }
    next.caption = p.caption;
  }

  // Detect a no-op.
  const current = note as unknown as Record<string, unknown>;
  let changed = false;
  for (const [k, v] of Object.entries(next)) {
    const cur = current[k];
    if (k === 'anchor') {
      const a = v as Note['anchor'];
      const c = cur as Note['anchor'];
      if (a.u !== c.u || a.v !== c.v) changed = true;
      else next[k] = c;
    } else if (k === 'fastener') {
      const a = v as Note['fastener'];
      const c = cur as Note['fastener'];
      if (a.kind !== c.kind || a.color !== c.color) changed = true;
      else next[k] = c;
    } else if (cur !== v) {
      changed = true;
    }
  }
  if (!changed) return ok(note);
  return ok({ ...note, ...next } as Note);
}

function replaceNote(doc: BoardDocument, note: Note): BoardDocument {
  return { ...doc, notes: doc.notes.map((n) => (n.id === note.id ? note : n)) };
}

const TRANSIENT_RESET: Pick<UIState, 'connectFromId' | 'pointerWorld' | 'dragPreview' | 'editingNoteId'> = {
  connectFromId: null,
  pointerWorld: null,
  dragPreview: null,
  editingNoteId: null,
};

export type BoardStore = ReturnType<typeof createBoardStore>;

export function createBoardStore(initial?: { document?: BoardDocument; camera?: Camera }) {
  return create<BoardState>()((set, get) => {
    /** Commit a document mutation as one history entry. No-op if unchanged. */
    const commit = (next: BoardDocument, uiPatch?: Partial<UIState>) => {
      const { document, history, ui } = get();
      if (next === document) {
        if (uiPatch) set({ ui: { ...ui, ...uiPatch } });
        return;
      }
      const past = [...history.past, document];
      if (past.length > LIMITS.maxHistory) past.splice(0, past.length - LIMITS.maxHistory);
      set({
        document: next,
        history: { past, future: [] },
        ui: uiPatch ? { ...ui, ...uiPatch } : ui,
      });
    };

    const findNote = (id: NoteId): Note | undefined => get().document.notes.find((n) => n.id === id);

    const addNote = (note: Note): Result<NoteId> => {
      const doc = get().document;
      if (doc.notes.length >= LIMITS.maxNotes) {
        return fail(`A board can hold at most ${LIMITS.maxNotes} cards.`);
      }
      commit(
        { ...doc, notes: [...doc.notes, note] },
        { selection: { kind: 'note', id: note.id }, editingNoteId: null, dragPreview: null },
      );
      return ok(note.id);
    };

    const placement = (center: Vec2, size: { width: number; height: number }): Result<Vec2> => {
      if (!center || !isFiniteNumber(center.x) || !isFiniteNumber(center.y)) {
        return fail('Card position must be finite.');
      }
      return ok({ x: clampCoord(center.x - size.width / 2), y: clampCoord(center.y - size.height / 2) });
    };

    const restore = (document: BoardDocument, past: BoardDocument[], future: BoardDocument[]) => {
      const ui = get().ui;
      set({
        document,
        history: { past, future },
        ui: {
          ...ui,
          ...TRANSIENT_RESET,
          selection: selectionExists(document, ui.selection) ? ui.selection : null,
        },
      });
    };

    const actions: BoardActions = {
      setCamera(camera) {
        const next = sanitizeCamera(camera);
        const ui = get().ui;
        const cur = ui.camera;
        if (cur.x === next.x && cur.y === next.y && cur.zoom === next.zoom) return;
        set({ ui: { ...ui, camera: next } });
      },

      setTool(tool) {
        const ui = get().ui;
        if (tool !== 'select' && tool !== 'pan' && tool !== 'connect') return;
        set({ ui: { ...ui, ...TRANSIENT_RESET, tool } });
      },

      select(selection) {
        const ui = get().ui;
        if (selection !== null && !selectionExists(get().document, selection)) return;
        set({ ui: { ...ui, selection } });
      },

      setPointerWorld(point) {
        const ui = get().ui;
        if (point === null) {
          if (ui.pointerWorld !== null) set({ ui: { ...ui, pointerWorld: null } });
          return;
        }
        if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) return;
        set({ ui: { ...ui, pointerWorld: { x: point.x, y: point.y } } });
      },

      setDragPreview(preview) {
        const ui = get().ui;
        if (preview === null) {
          if (ui.dragPreview !== null) set({ ui: { ...ui, dragPreview: null } });
          return;
        }
        if (!findNote(preview.noteId)) return;
        if (!isFiniteNumber(preview.x) || !isFiniteNumber(preview.y)) return;
        const next: NonNullable<UIState['dragPreview']> = {
          noteId: preview.noteId,
          x: clampCoord(preview.x),
          y: clampCoord(preview.y),
        };
        // Optional resize preview: clamp the size into the allowed range.
        for (const k of ['width', 'height'] as const) {
          const v = preview[k];
          if (v === undefined) continue;
          if (!isFiniteNumber(v)) return;
          next[k] = clampDimension(v);
        }
        set({ ui: { ...ui, dragPreview: next } });
      },

      commitDrag() {
        const { ui, document } = get();
        const preview = ui.dragPreview;
        if (!preview) return okVoid;
        const note = findNote(preview.noteId);
        if (!note) {
          set({ ui: { ...ui, dragPreview: null } });
          return fail('The card no longer exists.');
        }
        const patch: NotePatch = { x: preview.x, y: preview.y };
        if (preview.width !== undefined) patch.width = preview.width;
        if (preview.height !== undefined) patch.height = preview.height;
        const patched = applyNotePatch(note, patch);
        if (!patched.ok) {
          set({ ui: { ...ui, dragPreview: null } });
          return patched;
        }
        commit(patched.value === note ? document : replaceNote(document, patched.value), { dragPreview: null });
        return okVoid;
      },

      setEditingNote(id) {
        const ui = get().ui;
        if (id !== null && !findNote(id)) return;
        set({ ui: { ...ui, editingNoteId: id } });
      },

      cancelInteraction() {
        const ui = get().ui;
        set({ ui: { ...ui, ...TRANSIENT_RESET } });
      },

      chooseConnectEndpoint(id) {
        const { ui, document } = get();
        if (ui.tool !== 'connect') return fail('Choose the Connect tool to link cards.');
        if (!findNote(id)) return fail('That card no longer exists.');
        const from = ui.connectFromId;
        if (from === null || !findNote(from)) {
          set({ ui: { ...ui, connectFromId: id } });
          return ok<string | null>(null);
        }
        if (from === id) return fail('A card cannot be connected to itself. Choose another card.');
        const key = pairKey(from, id);
        if (document.connections.some((c) => pairKey(c.from, c.to) === key)) {
          return fail('These cards are already connected. Choose another card.');
        }
        if (document.connections.length >= LIMITS.maxConnections) {
          return fail(`A board can hold at most ${LIMITS.maxConnections} strings.`);
        }
        const connection: Connection = {
          id: newId(),
          from,
          to: id,
          color: document.appearance.defaultStringColor,
          width: DEFAULT_STRING_WIDTH,
          slack: DEFAULT_STRING_SLACK,
        };
        commit(
          { ...document, connections: [...document.connections, connection] },
          { connectFromId: null, selection: { kind: 'connection', id: connection.id } },
        );
        return ok<string | null>(connection.id);
      },

      addTextNote(center) {
        const pos = placement(center, DEFAULT_TEXT_NOTE_SIZE);
        if (!pos.ok) return pos;
        const a = get().document.appearance;
        const note: TextNote = {
          id: newId(),
          kind: 'text',
          x: pos.value.x,
          y: pos.value.y,
          width: DEFAULT_TEXT_NOTE_SIZE.width,
          height: DEFAULT_TEXT_NOTE_SIZE.height,
          rotationDeg: 0,
          anchor: { ...DEFAULT_ANCHOR },
          paperStyle: 'paper',
          paperColor: a.defaultPaperColor,
          textColor: a.defaultTextColor,
          fastener: { kind: 'auto', color: a.defaultFastenerColor },
          text: '',
        };
        return addNote(note);
      },

      addImageNote(center, image) {
        const pos = placement(center, DEFAULT_IMAGE_NOTE_SIZE);
        if (!pos.ok) return pos;
        const imageError = checkImageAsset(image);
        if (imageError) return fail(imageError);
        const a = get().document.appearance;
        const note: ImageNote = {
          id: newId(),
          kind: 'image',
          x: pos.value.x,
          y: pos.value.y,
          width: DEFAULT_IMAGE_NOTE_SIZE.width,
          height: DEFAULT_IMAGE_NOTE_SIZE.height,
          rotationDeg: 0,
          anchor: { ...DEFAULT_ANCHOR },
          paperStyle: 'photo',
          paperColor: a.defaultPaperColor,
          textColor: a.defaultTextColor,
          fastener: { kind: 'auto', color: a.defaultFastenerColor },
          image: { dataUrl: image.dataUrl, mime: image.mime, alt: image.alt },
          caption: '',
        };
        return addNote(note);
      },

      updateNote(id, patch) {
        const note = findNote(id);
        if (!note) return fail('That card no longer exists.');
        if (!patch || typeof patch !== 'object') return fail('Invalid change.');
        const patched = applyNotePatch(note, patch);
        if (!patched.ok) return patched;
        if (patched.value !== note) commit(replaceNote(get().document, patched.value));
        return okVoid;
      },

      bringToFront(id) {
        const doc = get().document;
        const index = doc.notes.findIndex((n) => n.id === id);
        if (index < 0) return fail('That card no longer exists.');
        if (index === doc.notes.length - 1) return okVoid;
        const note = doc.notes[index]!;
        const notes = doc.notes.filter((n) => n.id !== id);
        notes.push(note);
        commit({ ...doc, notes });
        return okVoid;
      },

      updateConnection(id, patch) {
        const doc = get().document;
        const conn = doc.connections.find((c) => c.id === id);
        if (!conn) return fail('That string no longer exists.');
        if (!patch || typeof patch !== 'object') return fail('Invalid change.');
        for (const key of Object.keys(patch)) {
          if (!['color', 'width', 'slack'].includes(key)) return fail(`Unsupported string property "${key}".`);
        }
        const next: Connection = { ...conn };
        if (patch.color !== undefined) {
          if (!isHexColor(patch.color)) return fail('Colors must be six-digit hex values like #A1B2C3.');
          next.color = patch.color;
        }
        if (patch.width !== undefined) {
          if (
            !isFiniteNumber(patch.width) ||
            patch.width < LIMITS.minStringWidth ||
            patch.width > LIMITS.maxStringWidth
          ) {
            return fail(`String thickness must be between ${LIMITS.minStringWidth} and ${LIMITS.maxStringWidth}.`);
          }
          next.width = patch.width;
        }
        if (patch.slack !== undefined) {
          if (!isFiniteNumber(patch.slack) || patch.slack < 0 || patch.slack > 1) {
            return fail('Slack must be between 0 and 1.');
          }
          next.slack = patch.slack;
        }
        if (next.color === conn.color && next.width === conn.width && next.slack === conn.slack) return okVoid;
        commit({ ...doc, connections: doc.connections.map((c) => (c.id === id ? next : c)) });
        return okVoid;
      },

      removeSelected() {
        const { ui, document } = get();
        const sel = ui.selection;
        if (!sel) return fail('Nothing is selected.');
        if (sel.kind === 'note') {
          if (!document.notes.some((n) => n.id === sel.id)) {
            set({ ui: { ...ui, selection: null } });
            return fail('That card no longer exists.');
          }
          commit(
            {
              ...document,
              notes: document.notes.filter((n) => n.id !== sel.id),
              connections: document.connections.filter((c) => c.from !== sel.id && c.to !== sel.id),
            },
            { ...TRANSIENT_RESET, selection: null },
          );
          return okVoid;
        }
        if (!document.connections.some((c) => c.id === sel.id)) {
          set({ ui: { ...ui, selection: null } });
          return fail('That string no longer exists.');
        }
        commit(
          { ...document, connections: document.connections.filter((c) => c.id !== sel.id) },
          { selection: null },
        );
        return okVoid;
      },

      updateAppearance(patch) {
        const doc = get().document;
        if (!patch || typeof patch !== 'object') return fail('Invalid change.');
        const allowed = ['material', 'defaultPaperColor', 'defaultTextColor', 'defaultFastenerColor', 'defaultStringColor'];
        for (const key of Object.keys(patch)) {
          if (!allowed.includes(key)) return fail(`Unsupported board property "${key}".`);
        }
        const next = { ...doc.appearance };
        if (patch.material !== undefined) {
          if (!isMaterial(patch.material)) return fail('Unknown board material.');
          next.material = patch.material;
        }
        for (const k of ['defaultPaperColor', 'defaultTextColor', 'defaultFastenerColor', 'defaultStringColor'] as const) {
          const v = patch[k];
          if (v !== undefined) {
            if (!isHexColor(v)) return fail('Colors must be six-digit hex values like #A1B2C3.');
            next[k] = v;
          }
        }
        const cur = doc.appearance;
        if (
          next.material === cur.material &&
          next.defaultPaperColor === cur.defaultPaperColor &&
          next.defaultTextColor === cur.defaultTextColor &&
          next.defaultFastenerColor === cur.defaultFastenerColor &&
          next.defaultStringColor === cur.defaultStringColor
        ) {
          return okVoid;
        }
        commit({ ...doc, appearance: next });
        return okVoid;
      },

      setSurfaceColor(material: Material, color) {
        if (!isMaterial(material)) return fail('Unknown board material.');
        if (!isHexColor(color)) return fail('Colors must be six-digit hex values like #A1B2C3.');
        const doc = get().document;
        if (doc.appearance.surfaceColors[material] === color) return okVoid;
        commit({
          ...doc,
          appearance: {
            ...doc.appearance,
            surfaceColors: { ...doc.appearance.surfaceColors, [material]: color },
          },
        });
        return okVoid;
      },

      renameBoard(name) {
        if (typeof name !== 'string') return fail('Board name must be text.');
        const trimmed = name.trim();
        if (trimmed.length < LIMITS.minBoardNameLength || trimmed.length > LIMITS.maxBoardNameLength) {
          return fail(`Board name must be 1–${LIMITS.maxBoardNameLength} characters.`);
        }
        const doc = get().document;
        if (doc.name === trimmed) return okVoid;
        commit({ ...doc, name: trimmed });
        return okVoid;
      },

      undo() {
        const { history, document } = get();
        const prev = history.past[history.past.length - 1];
        if (!prev) return;
        restore(prev, history.past.slice(0, -1), [document, ...history.future]);
      },

      redo() {
        const { history, document } = get();
        const next = history.future[0];
        if (!next) return;
        restore(next, [...history.past, document], history.future.slice(1));
      },

      replaceDocument(document, camera) {
        set({
          document,
          history: { past: [], future: [] },
          ui: makeInitialUI(sanitizeCamera(camera)),
        });
      },
    };

    return {
      document: initial?.document ?? makeEmptyBoard(),
      ui: makeInitialUI(initial?.camera ?? DEFAULT_CAMERA),
      history: { past: [], future: [] },
      actions,
    };
  });
}

/** The application store. */
export const useBoardStore = createBoardStore();

/** Stable actions selector. */
export const useBoardActions = (): BoardActions => useBoardStore((s) => s.actions);

/**
 * Reset the app store to a fresh empty board (tests only). Keeps `actions` stable.
 */
export function resetBoardStore(document: BoardDocument = makeEmptyBoard(), camera: Camera = DEFAULT_CAMERA): void {
  useBoardStore.setState({
    document,
    history: { past: [], future: [] },
    ui: makeInitialUI(camera),
  });
}
