/**
 * Floating board controls (agent 05): board menu and name, toolbar, zoom,
 * save status, inspector panels, confirmations, empty-state hint and global
 * shortcuts. Rendered in the viewport's untransformed chrome layer.
 */
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import {
  DEFAULT_CAMERA,
  LIMITS,
  makeDemoBoard,
  makeEmptyBoard,
  notify,
  useBoardActions,
  useBoardStore,
  useViewportApi,
} from '@/core';
import type { ControlsProps, PersistencePort, Result, SaveStatus, Selection, Tool } from '@/core';
import { ConfirmDialog } from './ConfirmDialog';
import { TextField } from './fields';
import { Icon } from './icons';
import type { IconName } from './icons';
import { BoardSettings, ConnectionInspector, NoteInspector } from './Inspector';
import { useIsolatedEvents } from './useIsolatedEvents';
import { useShortcuts } from './useShortcuts';
import {
  fitCamera,
  formatZoom,
  getChromeInsets,
  steppedZoom,
  usableCenterClient,
  zoomAroundUsableCenter,
} from './viewportMath';
import './controls.css';

type Busy = 'photo' | 'import' | 'export' | null;
type ReplaceKind = 'new' | 'demo' | 'import';
interface PendingConfirm {
  kind: ReplaceKind;
  run(): void;
}

const CONFIRM_TEXT: Record<ReplaceKind, { title: string; message: string; confirmLabel: string }> = {
  new: {
    title: 'Start a new empty board?',
    message: 'This replaces the current board. Export it first if you want to keep a copy. Undo history is cleared.',
    confirmLabel: 'Replace with empty board',
  },
  demo: {
    title: 'Load the demo board?',
    message: 'This replaces the current board with the demo. Export it first if you want to keep a copy.',
    confirmLabel: 'Replace with demo',
  },
  import: {
    title: 'Import a board file?',
    message:
      'A valid file replaces the current board. Export it first if you want to keep a copy. An invalid file changes nothing.',
    confirmLabel: 'Choose file to import',
  },
};

const TOOLS: { tool: Tool; label: string; shortcut: string; icon: IconName }[] = [
  { tool: 'select', label: 'Select', shortcut: 'V', icon: 'select' },
  { tool: 'pan', label: 'Hand (pan)', shortcut: 'H', icon: 'pan' },
  { tool: 'connect', label: 'Connect with string', shortcut: 'C', icon: 'connect' },
];

const SAVE_LABELS: Record<SaveStatus, string> = {
  loading: 'Loading…',
  pending: 'Unsaved changes',
  saving: 'Saving…',
  saved: 'Saved on this device',
  error: 'Not saved',
  disabled: 'Saving is off',
};

function selectionKey(selection: Selection): string | null {
  return selection ? `${selection.kind}:${selection.id}` : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Unknown error.';
}

function IconButton(props: {
  label: string;
  icon: IconName;
  shortcut?: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  const title = props.shortcut ? `${props.label} (${props.shortcut})` : props.label;
  return (
    <button
      type="button"
      className="ctl-icon-button"
      aria-label={props.label}
      aria-pressed={props.pressed}
      aria-keyshortcuts={props.shortcut}
      title={title}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} />
    </button>
  );
}

/** A floating UI region: pointer events enabled, board gestures isolated. */
function Region(props: { className: string; children: ReactNode; label?: string; role?: string; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useIsolatedEvents(ref);
  return (
    <div
      ref={ref}
      className={props.className}
      data-board-ui
      role={props.role}
      aria-label={props.label}
      data-testid={props.testId}
    >
      {props.children}
    </div>
  );
}

export function Controls(props: ControlsProps) {
  const { storage } = props;
  const api = useViewportApi();
  const actions = useBoardActions();
  const tool = useBoardStore((s) => s.ui.tool);
  const selection = useBoardStore((s) => s.ui.selection);
  const connectFromId = useBoardStore((s) => s.ui.connectFromId);
  const zoom = useBoardStore((s) => s.ui.camera.zoom);
  const canUndo = useBoardStore((s) => s.history.past.length > 0);
  const canRedo = useBoardStore((s) => s.history.future.length > 0);
  const boardName = useBoardStore((s) => s.document.name);
  const isEmpty = useBoardStore((s) => s.document.notes.length === 0);

  const [menuOpen, setMenuOpen] = useState(false);
  // Settings stay visible until the selection changes or the user closes them.
  const [settingsFor, setSettingsFor] = useState<{ key: string | null } | null>(null);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  const selKey = selectionKey(selection);
  const settingsVisible = settingsFor !== null && settingsFor.key === selKey;
  const selectionVisible = !settingsVisible && selection !== null;
  const panelOpen = settingsVisible || selectionVisible;

  // ---- camera and placement helpers (read live state at call time) --------
  const insets = () => getChromeInsets(api.getRect(), panelOpen);
  const usableCenterWorld = () => api.clientToWorld(usableCenterClient(api.getRect(), insets()));
  const zoomBy = (direction: 1 | -1) => {
    const camera = useBoardStore.getState().ui.camera;
    actions.setCamera(zoomAroundUsableCenter(camera, api.getRect(), insets(), steppedZoom(camera.zoom, direction)));
  };
  const resetZoom = () => {
    const camera = useBoardStore.getState().ui.camera;
    actions.setCamera(zoomAroundUsableCenter(camera, api.getRect(), insets(), 1));
  };
  const fit = () => {
    actions.setCamera(fitCamera(useBoardStore.getState().document.notes, api.getRect(), insets()));
  };
  const addText = () => {
    const result = actions.addTextNote(usableCenterWorld());
    if (!result.ok) notify(result.error, 'error');
  };

  // ---- board replacement --------------------------------------------------
  const requestReplace = (kind: ReplaceKind, run: () => void) => {
    setMenuOpen(false);
    const doc = useBoardStore.getState().document;
    if (doc.notes.length === 0 && doc.connections.length === 0) run();
    else setPending({ kind, run });
  };
  const newBoard = () =>
    requestReplace('new', () => {
      actions.replaceDocument(makeEmptyBoard(), DEFAULT_CAMERA);
      setSettingsFor(null);
      notify('Started a new empty board.');
    });
  const loadDemo = () =>
    requestReplace('demo', () => {
      const demo = makeDemoBoard();
      actions.replaceDocument(demo, fitCamera(demo.notes, api.getRect(), getChromeInsets(api.getRect(), false)));
      setSettingsFor(null);
      notify('Loaded the demo board.');
    });
  const startImport = () => requestReplace('import', () => importInput.current?.click());

  const onImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('import');
    try {
      const result = await storage.importBoard(file);
      if (result.ok) {
        setSettingsFor(null);
        notify(`Imported "${useBoardStore.getState().document.name}".`);
      } else {
        notify(result.error, 'error');
      }
    } catch (error) {
      notify(`Import failed: ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const exportBoard = async () => {
    setMenuOpen(false);
    setBusy('export');
    try {
      const result = await storage.exportBoard();
      if (result.ok) notify('Board exported.');
      else notify(result.error, 'error');
    } catch (error) {
      notify(`Export failed: ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const onPhotoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    // Reject the result if the board is replaced while the image is prepared.
    const documentId = useBoardStore.getState().document.id;
    setBusy('photo');
    try {
      const prepared = await storage.prepareImage(file);
      if (!prepared.ok) {
        notify(prepared.error, 'error');
        return;
      }
      if (useBoardStore.getState().document.id !== documentId) {
        notify('The board was replaced while the photo was loading, so the photo was not added.', 'error');
        return;
      }
      const added = actions.addImageNote(usableCenterWorld(), prepared.value);
      if (!added.ok) notify(added.error, 'error');
    } catch (error) {
      notify(`Could not add the photo: ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const openSettings = () => {
    setMenuOpen(false);
    setSettingsFor({ key: selKey });
  };
  const closePanel = () => {
    if (settingsVisible) setSettingsFor(null);
    else actions.select(null);
  };

  useShortcuts({
    addText,
    fit,
    resetZoom,
    zoom: zoomBy,
    closeMenu: () => {
      if (!menuOpen) return false;
      setMenuOpen(false);
      return true;
    },
    closePanel: () => {
      if (!settingsVisible) return false;
      setSettingsFor(null);
      return true;
    },
  });

  return (
    <div className="ctl-root" data-testid="controls">
      <BoardBar
        name={boardName}
        menuOpen={menuOpen}
        busy={busy}
        onToggleMenu={() => setMenuOpen((open) => !open)}
        onCloseMenu={() => setMenuOpen(false)}
        onRename={(name) => {
          const result = actions.renameBoard(name);
          if (!result.ok) notify(result.error, 'error');
          return result;
        }}
        onNew={newBoard}
        onDemo={loadDemo}
        onImport={startImport}
        onExport={() => void exportBoard()}
        onSettings={openSettings}
      />

      <Region className="ctl-toolbar" role="toolbar" label="Board tools" testId="toolbar">
        <div className="ctl-group">
          {TOOLS.map((t) => (
            <IconButton
              key={t.tool}
              label={t.label}
              icon={t.icon}
              shortcut={t.shortcut}
              pressed={tool === t.tool}
              onClick={() => actions.setTool(t.tool)}
            />
          ))}
        </div>
        <span className="ctl-separator" aria-hidden="true" />
        <div className="ctl-group">
          <IconButton label="Add text card" icon="text" shortcut="N" onClick={addText} />
          <IconButton
            label={busy === 'photo' ? 'Adding photo…' : 'Add photo card'}
            icon="photo"
            disabled={busy === 'photo'}
            onClick={() => photoInput.current?.click()}
          />
        </div>
        <span className="ctl-separator" aria-hidden="true" />
        <div className="ctl-group">
          <IconButton label="Undo" icon="undo" shortcut="Control+Z" disabled={!canUndo} onClick={actions.undo} />
          <IconButton label="Redo" icon="redo" shortcut="Control+Shift+Z" disabled={!canRedo} onClick={actions.redo} />
        </div>
      </Region>

      {tool === 'connect' ? (
        <div className="ctl-hint-bubble" role="status">
          {connectFromId === null
            ? 'Click a card to start a string.'
            : 'Click another card to connect it. Press Esc to cancel.'}
        </div>
      ) : null}

      {settingsVisible ? <BoardSettings onClose={closePanel} /> : null}
      {selectionVisible && selection?.kind === 'note' ? (
        <NoteInspector key={selKey} id={selection.id} onClose={closePanel} />
      ) : null}
      {selectionVisible && selection?.kind === 'connection' ? (
        <ConnectionInspector key={selKey} id={selection.id} onClose={closePanel} />
      ) : null}

      <StatusBar storage={storage} busy={busy} onExport={() => void exportBoard()} />

      <Region className="ctl-zoombar" role="toolbar" label="Zoom" testId="zoombar">
        <IconButton label="Zoom out" icon="zoomOut" shortcut="-" onClick={() => zoomBy(-1)} />
        <output className="ctl-zoom-value" aria-label="Zoom level" aria-live="off">
          {formatZoom(zoom)}
        </output>
        <IconButton label="Zoom in" icon="zoomIn" shortcut="+" onClick={() => zoomBy(1)} />
        <button
          type="button"
          className="ctl-text-button"
          aria-label="Reset zoom to 100%"
          aria-keyshortcuts="0"
          title="Reset zoom to 100% (0)"
          onClick={resetZoom}
        >
          1:1
        </button>
        <IconButton label="Fit all cards" icon="fit" shortcut="F" onClick={fit} />
      </Region>

      {isEmpty ? (
        <Region className="ctl-empty" label="Empty board" testId="empty-hint">
          <p className="ctl-empty__title">This board is empty</p>
          <p className="ctl-empty__text">
            Add a text card (N) or a photo from the toolbar, or load the demo board.
          </p>
          <div className="ctl-empty__actions">
            <button type="button" className="ctl-button ctl-button--primary" onClick={addText}>
              Add your first card
            </button>
            <button type="button" className="ctl-button" onClick={loadDemo}>
              Show the demo
            </button>
          </div>
        </Region>
      ) : null}

      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="photo-input"
        onChange={(event) => void onPhotoFile(event)}
      />
      <input
        ref={importInput}
        type="file"
        accept="application/json,.json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="import-input"
        onChange={(event) => void onImportFile(event)}
      />

      {pending ? (
        <ConfirmDialog
          {...CONFIRM_TEXT[pending.kind]}
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const run = pending.run;
            setPending(null);
            run();
          }}
        />
      ) : null}
    </div>
  );
}

function BoardBar(props: {
  name: string;
  menuOpen: boolean;
  busy: Busy;
  onToggleMenu(): void;
  onCloseMenu(): void;
  onRename(name: string): Result;
  onNew(): void;
  onDemo(): void;
  onImport(): void;
  onExport(): void;
  onSettings(): void;
}) {
  const { menuOpen, onCloseMenu } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  useIsolatedEvents(rootRef);

  // Close on a pointer press outside the menu (capture phase, so isolated
  // regions still count as "outside").
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      onCloseMenu();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [menuOpen, onCloseMenu]);

  const item = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" className="ctl-menu__item" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <div ref={rootRef} className="ctl-boardbar" data-board-ui data-testid="board-bar">
      <button
        type="button"
        className="ctl-icon-button"
        aria-label="Board menu"
        aria-haspopup="true"
        aria-expanded={menuOpen}
        aria-controls="ctl-board-menu"
        onClick={props.onToggleMenu}
      >
        <Icon name="menu" />
      </button>
      <TextField
        className="ctl-boardname"
        label="Board name"
        hideLabel
        value={props.name}
        maxLength={LIMITS.maxBoardNameLength}
        onCommit={props.onRename}
      />
      {menuOpen ? (
        <div
          id="ctl-board-menu"
          className="ctl-menu"
          role="group"
          aria-label="Board menu"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              onCloseMenu();
            }
          }}
        >
          {item('New empty board…', props.onNew)}
          {item('Load demo board…', props.onDemo)}
          <hr className="ctl-menu__divider" />
          {item(props.busy === 'import' ? 'Importing…' : 'Import board file…', props.onImport, props.busy === 'import')}
          {item(props.busy === 'export' ? 'Exporting…' : 'Export board file', props.onExport, props.busy === 'export')}
          <hr className="ctl-menu__divider" />
          {item('Board settings', props.onSettings)}
        </div>
      ) : null}
    </div>
  );
}

function StatusBar(props: { storage: PersistencePort; busy: Busy; onExport(): void }) {
  const { status, message } = props.storage;
  return (
    <Region className={`ctl-status ctl-status--${status}`} testId="save-status">
      <span className="ctl-status__dot" aria-hidden="true" />
      <span role="status" className="ctl-status__text">
        {SAVE_LABELS[status]}
        {message && (status === 'error' || status === 'disabled') ? (
          <span className="ctl-status__message">: {message}</span>
        ) : null}
      </span>
      {status === 'error' ? (
        <button type="button" className="ctl-text-button" disabled={props.busy === 'export'} onClick={props.onExport}>
          Export a backup
        </button>
      ) : null}
    </Region>
  );
}
