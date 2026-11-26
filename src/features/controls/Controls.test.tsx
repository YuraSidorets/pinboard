import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fitCameraToNotes, getNotifications, useBoardStore } from '@/core';
import type { ImageAsset, Result, SaveStatus } from '@/core';
import {
  makeTestBoard,
  makeTestImageNote,
  makeTestTextNote,
  resetTestStore,
  TEST_VIEWPORT_RECT,
  TestViewport,
  TINY_PNG_DATA_URL,
} from '@/core/testing';
import { Controls } from './Controls';
import { makeMockStorage, renderControls } from './testUtils';
import { PANEL_INSET } from './viewportMath';

const state = () => useBoardStore.getState();
const doc = () => state().document;
const errors = () => getNotifications().filter((n) => n.kind === 'error').map((n) => n.message);

/** Usable center with the panel closed, in client space, for TEST_VIEWPORT_RECT. */
const CENTER_CLIENT = { x: 40 + 16 + (1000 - 32) / 2, y: 30 + 64 + (700 - 64 - 56) / 2 };

function noteCenter(id: string) {
  const n = doc().notes.find((note) => note.id === id);
  if (!n) throw new Error(`missing note ${id}`);
  return { x: n.x + n.width / 2, y: n.y + n.height / 2 };
}

beforeEach(() => {
  resetTestStore();
});

describe('toolbar', () => {
  it('switches tools and shows the active tool with aria-pressed', () => {
    renderControls();
    const connect = screen.getByRole('button', { name: 'Connect with string' });
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(connect);
    expect(state().ui.tool).toBe('connect');
    expect(connect).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Click a card to start a string.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hand (pan)' }));
    expect(state().ui.tool).toBe('pan');
  });

  it('adds a text card centered in the usable area at zoom 1', () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Add text card' }));
    expect(doc().notes).toHaveLength(1);
    const id = doc().notes[0]!.id;
    expect(state().ui.selection).toEqual({ kind: 'note', id });
    const expected = { x: CENTER_CLIENT.x - TEST_VIEWPORT_RECT.left, y: CENTER_CLIENT.y - TEST_VIEWPORT_RECT.top };
    expect(noteCenter(id)).toEqual(expected);
  });

  it('adds a text card at the world point under the usable center for a panned, zoomed camera', () => {
    resetTestStore(undefined, { x: 100, y: 50, zoom: 2 });
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Add text card' }));
    const id = doc().notes[0]!.id;
    expect(noteCenter(id)).toEqual({
      x: (CENTER_CLIENT.x - TEST_VIEWPORT_RECT.left - 100) / 2,
      y: (CENTER_CLIENT.y - TEST_VIEWPORT_RECT.top - 50) / 2,
    });
  });

  it('enables undo and redo from history', () => {
    renderControls();
    const undo = screen.getByRole('button', { name: 'Undo' });
    const redo = screen.getByRole('button', { name: 'Redo' });
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Add text card' }));
    expect(undo).toBeEnabled();
    fireEvent.click(undo);
    expect(doc().notes).toHaveLength(0);
    expect(redo).toBeEnabled();
    expect(undo).toBeDisabled();
    fireEvent.click(redo);
    expect(doc().notes).toHaveLength(1);
  });

  it('isolates pointer and wheel events on UI regions from the board', () => {
    const outer = vi.fn();
    renderControls();
    const root = screen.getByTestId('controls').parentElement!;
    root.addEventListener('pointerdown', outer);
    root.addEventListener('wheel', outer);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Add text card' }));
    fireEvent.wheel(screen.getByTestId('zoombar'));
    expect(outer).not.toHaveBeenCalled();
    for (const region of [screen.getByTestId('toolbar'), screen.getByTestId('zoombar'), screen.getByTestId('board-bar')]) {
      expect(region).toHaveAttribute('data-board-ui');
    }
  });

  it('shows the empty-state hint only for an empty board', () => {
    renderControls();
    const hint = screen.getByTestId('empty-hint');
    fireEvent.click(within(hint).getByRole('button', { name: 'Add your first card' }));
    expect(doc().notes).toHaveLength(1);
    expect(screen.queryByTestId('empty-hint')).not.toBeInTheDocument();
  });
});

describe('zoom controls', () => {
  it('zooms in and out around the usable center and shows the percentage', () => {
    resetTestStore(makeTestBoard(), { x: 13, y: -7, zoom: 1 });
    renderControls();
    const before = clientToWorld(CENTER_CLIENT);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(state().ui.camera.zoom).toBeCloseTo(1.25);
    expect(screen.getByLabelText('Zoom level')).toHaveTextContent('125%');
    const after = clientToWorld(CENTER_CLIENT);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(state().ui.camera.zoom).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom to 100%' }));
    expect(state().ui.camera.zoom).toBe(1);
    expect(doc()).toBe(doc());
    expect(state().history.past).toHaveLength(0);
  });

  it('fits all cards with toolbar insets, and a wider right inset while the inspector is open', () => {
    resetTestStore(makeTestBoard());
    renderControls();
    const size = { width: TEST_VIEWPORT_RECT.width, height: TEST_VIEWPORT_RECT.height };
    fireEvent.click(screen.getByRole('button', { name: 'Fit all cards' }));
    expect(state().ui.camera).toEqual(fitCameraToNotes(doc().notes, size, { top: 64, right: 16, bottom: 56, left: 16 }));
    act(() => state().actions.select({ kind: 'note', id: 'a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fit all cards' }));
    expect(state().ui.camera).toEqual(
      fitCameraToNotes(doc().notes, size, { top: 64, right: PANEL_INSET, bottom: 56, left: 16 }),
    );
  });
});

function clientToWorld(p: { x: number; y: number }) {
  const c = state().ui.camera;
  return { x: (p.x - TEST_VIEWPORT_RECT.left - c.x) / c.zoom, y: (p.y - TEST_VIEWPORT_RECT.top - c.y) / c.zoom };
}

describe('note inspector', () => {
  beforeEach(() => {
    resetTestStore(makeTestBoard());
  });

  const openNote = (id = 'a') => {
    renderControls();
    act(() => state().actions.select({ kind: 'note', id }));
    return screen.getByTestId('note-inspector');
  };

  it('rejects invalid numbers without mutating the document and commits a valid value once', () => {
    const panel = openNote();
    const width = within(panel).getByLabelText(/^Width/);
    const original = doc();

    fireEvent.change(width, { target: { value: 'abc' } });
    fireEvent.blur(width);
    expect(doc()).toBe(original);
    expect(width).toHaveAttribute('aria-invalid', 'true');
    expect(within(panel).getByRole('alert')).toHaveTextContent('Width must be a number.');

    fireEvent.change(width, { target: { value: '5000' } });
    fireEvent.keyDown(width, { key: 'Enter' });
    expect(doc()).toBe(original);
    expect(within(panel).getByRole('alert')).toHaveTextContent('Width must be between 80 and 1200.');

    // Escape restores the committed value and clears the error.
    fireEvent.keyDown(width, { key: 'Escape' });
    expect(width).toHaveValue('240');
    expect(width).not.toHaveAttribute('aria-invalid');

    // Typing does not commit per keystroke.
    fireEvent.change(width, { target: { value: '3' } });
    fireEvent.change(width, { target: { value: '30' } });
    fireEvent.change(width, { target: { value: '300' } });
    expect(doc()).toBe(original);
    fireEvent.keyDown(width, { key: 'Enter' });
    expect(doc().notes[0]!.width).toBe(300);
    expect(state().history.past).toHaveLength(1);
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'a' });
  });

  it('edits height, rotation and position through validated commands', () => {
    const panel = openNote();
    const commit = (label: RegExp, value: string) => {
      const input = within(panel).getByLabelText(label);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    commit(/^Height/, '200');
    commit(/^Rotation/, '-12.5');
    commit(/^X/, '-40');
    commit(/^Y/, '25');
    expect(doc().notes[0]).toMatchObject({ height: 200, rotationDeg: -12.5, x: -40, y: 25, width: 240 });
    expect(state().history.past).toHaveLength(4);
    // Unchanged blur does not create history.
    const h = within(panel).getByLabelText(/^Height/);
    fireEvent.focus(h);
    fireEvent.blur(h);
    expect(state().history.past).toHaveLength(4);
  });

  it('groups color picker input events into one commit on change', () => {
    const panel = openNote();
    const picker = within(panel).getByLabelText('Paper color picker');
    const original = doc();
    fireEvent.input(picker, { target: { value: '#111111' } });
    fireEvent.input(picker, { target: { value: '#222222' } });
    fireEvent.input(picker, { target: { value: '#335577' } });
    expect(doc()).toBe(original);
    expect(within(panel).getByLabelText('Paper color')).toHaveValue('#335577');
    fireEvent.change(picker, { target: { value: '#335577' } });
    expect(doc().notes[0]!.paperColor).toBe('#335577');
    expect(state().history.past).toHaveLength(1);
  });

  it('validates the hex text field', () => {
    const panel = openNote();
    const hex = within(panel).getByLabelText('Text color');
    const original = doc();
    fireEvent.change(hex, { target: { value: '#12' } });
    fireEvent.keyDown(hex, { key: 'Enter' });
    expect(doc()).toBe(original);
    expect(hex).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(hex, { target: { value: 'a1b2c3' } });
    fireEvent.blur(hex);
    expect(doc().notes[0]!.textColor).toBe('#A1B2C3');
  });

  it('offers paper styles allowed for the card kind and changes them', () => {
    const photo = makeTestImageNote({ id: 'p' });
    resetTestStore({ ...makeTestBoard(), notes: [makeTestTextNote({ id: 'a' }), photo] });
    let panel = openNote('a');
    const style = within(panel).getByLabelText('Paper style');
    expect(within(style).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['paper', 'sticky', 'index']);
    fireEvent.change(style, { target: { value: 'sticky' } });
    expect(doc().notes[0]!.paperStyle).toBe('sticky');

    act(() => state().actions.select({ kind: 'note', id: 'p' }));
    panel = screen.getByTestId('note-inspector');
    expect(within(panel).getByRole('heading')).toHaveTextContent('Photo card');
    const photoStyle = within(panel).getByLabelText('Paper style');
    expect(within(photoStyle).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual([
      'photo',
      'paper',
      'index',
    ]);
  });

  it('changes fastener kind and color', () => {
    const panel = openNote();
    const kind = within(panel).getByLabelText('Fastener type');
    expect(within(kind).getByRole('option', { name: 'Automatic (pushpin)' })).toBeInTheDocument();
    fireEvent.change(kind, { target: { value: 'magnet' } });
    expect(doc().notes[0]!.fastener.kind).toBe('magnet');
    const color = within(panel).getByLabelText('Fastener color');
    fireEvent.change(color, { target: { value: '#00AA11' } });
    fireEvent.blur(color);
    expect(doc().notes[0]!.fastener).toEqual({ kind: 'magnet', color: '#00AA11' });
  });

  it('brings a card to front and deletes it with its strings', () => {
    const panel = openNote('a');
    fireEvent.click(within(panel).getByRole('button', { name: 'Bring to front' }));
    expect(doc().notes.map((n) => n.id)).toEqual(['b', 'a']);
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete card' }));
    expect(doc().notes.map((n) => n.id)).toEqual(['b']);
    expect(doc().connections).toHaveLength(0);
    expect(screen.queryByTestId('note-inspector')).not.toBeInTheDocument();
  });

  it('closes the inspector by clearing the selection', () => {
    const panel = openNote();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close text card' }));
    expect(state().ui.selection).toBeNull();
    expect(screen.queryByTestId('note-inspector')).not.toBeInTheDocument();
  });
});

describe('string inspector', () => {
  it('edits color, thickness and slack with bounds and deletes the string', () => {
    resetTestStore(makeTestBoard());
    renderControls();
    act(() => state().actions.select({ kind: 'connection', id: 'ab' }));
    const panel = screen.getByTestId('string-inspector');
    const original = doc();

    const thickness = within(panel).getByLabelText(/^Thickness/);
    fireEvent.change(thickness, { target: { value: '5' } });
    fireEvent.blur(thickness);
    expect(doc()).toBe(original);
    expect(within(panel).getByRole('alert')).toHaveTextContent('Thickness must be between 0.5 and 4.');
    fireEvent.change(thickness, { target: { value: '2.5' } });
    fireEvent.blur(thickness);

    const slack = within(panel).getByLabelText(/^Slack/);
    fireEvent.change(slack, { target: { value: '-0.1' } });
    fireEvent.blur(slack);
    expect(doc().connections[0]!.slack).toBe(0.25);
    fireEvent.change(slack, { target: { value: '0.6' } });
    fireEvent.keyDown(slack, { key: 'Enter' });

    const color = within(panel).getByLabelText('String color');
    fireEvent.change(color, { target: { value: '#223344' } });
    fireEvent.blur(color);
    expect(doc().connections[0]).toMatchObject({ width: 2.5, slack: 0.6, color: '#223344' });
    expect(state().history.past).toHaveLength(3);

    fireEvent.click(within(panel).getByRole('button', { name: 'Delete string' }));
    expect(doc().connections).toHaveLength(0);
    expect(doc().notes).toHaveLength(2);
  });
});

describe('board settings', () => {
  const openSettings = () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
    return screen.getByTestId('board-settings');
  };

  it('switches material and edits the tint of the current material only', () => {
    resetTestStore(makeTestBoard());
    const panel = openSettings();
    const corkBefore = doc().appearance.surfaceColors.cork;
    fireEvent.click(within(panel).getByRole('button', { name: 'Magnetic whiteboard' }));
    expect(doc().appearance.material).toBe('magnetic');
    expect(within(panel).getByRole('button', { name: 'Magnetic whiteboard' })).toHaveAttribute('aria-pressed', 'true');
    const tint = within(panel).getByLabelText('Whiteboard tint');
    fireEvent.change(tint, { target: { value: '#D0D4D8' } });
    fireEvent.blur(tint);
    expect(doc().appearance.surfaceColors).toEqual({ cork: corkBefore, magnetic: '#D0D4D8' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Cork' }));
    expect(within(panel).getByLabelText('Cork tint')).toHaveValue(corkBefore);
    expect(doc().notes).toHaveLength(2);
    expect(doc().connections).toHaveLength(1);
  });

  it('changes defaults without changing existing items; new items copy the defaults', () => {
    resetTestStore(makeTestBoard());
    const panel = openSettings();
    const before = doc().notes;
    const set = (label: string, value: string) => {
      const input = within(panel).getByLabelText(label);
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
    };
    set('Default paper color', '#ABCDEF');
    set('Default text color', '#101010');
    set('Default fastener color', '#00FF00');
    set('Default string color', '#0000FF');
    expect(doc().appearance).toMatchObject({
      defaultPaperColor: '#ABCDEF',
      defaultTextColor: '#101010',
      defaultFastenerColor: '#00FF00',
      defaultStringColor: '#0000FF',
    });
    expect(doc().notes).toBe(before);
    expect(doc().connections[0]!.color).toBe('#B52C39');

    fireEvent.click(screen.getByRole('button', { name: 'Add text card' }));
    const added = doc().notes[doc().notes.length - 1]!;
    expect(added).toMatchObject({ paperColor: '#ABCDEF', textColor: '#101010', fastener: { kind: 'auto', color: '#00FF00' } });
  });

  it('closes with the close button and when the selection changes', () => {
    resetTestStore(makeTestBoard());
    const panel = openSettings();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close board settings' }));
    expect(screen.queryByTestId('board-settings')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
    act(() => state().actions.select({ kind: 'note', id: 'a' }));
    expect(screen.queryByTestId('board-settings')).not.toBeInTheDocument();
    expect(screen.getByTestId('note-inspector')).toBeInTheDocument();
  });
});

describe('board menu and replacement', () => {
  it('asks before replacing a nonempty board, and cancel keeps it', () => {
    resetTestStore(makeTestBoard());
    renderControls();
    const original = doc();
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'New empty board…' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Start a new empty board?' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(doc()).toBe(original);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'New empty board…' }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(doc()).toBe(original);

    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'New empty board…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Replace with empty board' }));
    expect(doc().notes).toHaveLength(0);
    expect(doc().id).not.toBe(original.id);
    expect(state().ui.camera).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(state().history.past).toHaveLength(0);
  });

  it('loads the demo without confirmation on an empty board', () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Load demo board…' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(doc().notes.length).toBeGreaterThan(0);
    expect(doc().connections.length).toBeGreaterThanOrEqual(3);
  });

  it('renames the board on Enter and rejects an empty name', () => {
    renderControls();
    const name = screen.getByLabelText('Board name');
    fireEvent.change(name, { target: { value: '  Case notes ' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(doc().name).toBe('Case notes');
    const before = doc();
    fireEvent.change(name, { target: { value: '   ' } });
    fireEvent.blur(name);
    expect(doc()).toBe(before);
    expect(name).toHaveAttribute('aria-invalid', 'true');
  });

  it('closes the menu with Escape and with an outside press', () => {
    renderControls();
    const button = screen.getByRole('button', { name: 'Board menu' });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Zoom in' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('import and export', () => {
  const pickFile = (input: HTMLElement, file: File) => fireEvent.change(input, { target: { files: [file] } });

  it('confirms before import on a nonempty board and opens the file picker only after confirmation', async () => {
    resetTestStore(makeTestBoard());
    const storage = makeMockStorage();
    renderControls(storage);
    const input = screen.getByTestId('import-input') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import board file…' }));
    expect(click).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Choose file to import' }));
    expect(click).toHaveBeenCalledTimes(1);

    const file = new File(['{}'], 'board.json', { type: 'application/json' });
    pickFile(input, file);
    await waitFor(() => expect(storage.importBoard).toHaveBeenCalledWith(file));
    await waitFor(() => expect(getNotifications().some((n) => n.message.startsWith('Imported'))).toBe(true));
  });

  it('reports an invalid import and leaves the board unchanged', async () => {
    resetTestStore(makeTestBoard());
    const storage = makeMockStorage({
      importBoard: vi.fn(async (): Promise<Result> => ({ ok: false, error: 'This file is not a Pinboard board.' })),
    });
    renderControls(storage);
    const original = doc();
    pickFile(screen.getByTestId('import-input'), new File(['nope'], 'x.json'));
    await waitFor(() => expect(errors()).toContain('This file is not a Pinboard board.'));
    expect(doc()).toBe(original);
  });

  it('closes board settings after a successful import', async () => {
    const storage = makeMockStorage();
    renderControls(storage);
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Board settings' }));
    expect(screen.getByTestId('board-settings')).toBeInTheDocument();
    pickFile(screen.getByTestId('import-input'), new File(['{}'], 'b.json'));
    await waitFor(() => expect(screen.queryByTestId('board-settings')).not.toBeInTheDocument());
  });

  it('exports from the menu and shows export errors', async () => {
    const storage = makeMockStorage({
      exportBoard: vi.fn(async (): Promise<Result> => ({ ok: false, error: 'Download blocked.' })),
    });
    renderControls(storage);
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export board file' }));
    await waitFor(() => expect(errors()).toContain('Download blocked.'));
    expect(storage.exportBoard).toHaveBeenCalledTimes(1);
  });
});

describe('photo cards', () => {
  const image: ImageAsset = { dataUrl: TINY_PNG_DATA_URL, mime: 'image/png', alt: 'tiny' };
  const pick = () =>
    fireEvent.change(screen.getByTestId('photo-input'), {
      target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] },
    });

  it('accepts only JPEG, PNG and WebP in the picker', () => {
    renderControls();
    expect(screen.getByTestId('photo-input')).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
  });

  it('adds a prepared image at the usable center', async () => {
    const storage = makeMockStorage({ prepareImage: vi.fn(async () => ({ ok: true as const, value: image })) });
    renderControls(storage);
    pick();
    await waitFor(() => expect(doc().notes).toHaveLength(1));
    const note = doc().notes[0]!;
    expect(note.kind).toBe('image');
    expect(noteCenter(note.id)).toEqual({ x: CENTER_CLIENT.x - 40, y: CENTER_CLIENT.y - 30 });
  });

  it('shows image preparation errors and adds nothing', async () => {
    const storage = makeMockStorage({
      prepareImage: vi.fn(async () => ({ ok: false as const, error: 'Images must be at most 5 MiB.' })),
    });
    renderControls(storage);
    pick();
    await waitFor(() => expect(errors()).toContain('Images must be at most 5 MiB.'));
    expect(doc().notes).toHaveLength(0);
  });

  it('drops a prepared image if the board was replaced meanwhile', async () => {
    let resolve: (r: Result<ImageAsset>) => void = () => {};
    const storage = makeMockStorage({
      prepareImage: vi.fn(() => new Promise<Result<ImageAsset>>((r) => (resolve = r))),
    });
    renderControls(storage);
    pick();
    expect(screen.getByRole('button', { name: 'Adding photo…' })).toBeDisabled();
    act(() => {
      state().actions.replaceDocument(makeTestBoard(), { x: 0, y: 0, zoom: 1 });
    });
    await act(async () => resolve({ ok: true, value: image }));
    await waitFor(() => expect(errors().some((m) => m.includes('photo was not added'))).toBe(true));
    expect(doc().notes.map((n) => n.id)).toEqual(['a', 'b']);
  });
});

describe('save status', () => {
  it('shows saved only when storage reports saved', () => {
    const { rerender } = renderControls(makeMockStorage({ status: 'pending' }));
    const status = () => within(screen.getByTestId('save-status')).getByRole('status');
    expect(status()).toHaveTextContent('Unsaved changes');
    expect(status()).not.toHaveTextContent('Saved');
    rerender(<StatusHarness status="saving" />);
    expect(status()).toHaveTextContent('Saving…');
    rerender(<StatusHarness status="saved" />);
    expect(status()).toHaveTextContent('Saved on this device');
  });

  it('keeps a write error visible with an export action', async () => {
    const storage = makeMockStorage({ status: 'error', message: 'Storage quota exceeded.' });
    renderControls(storage);
    const region = screen.getByTestId('save-status');
    expect(within(region).getByRole('status')).toHaveTextContent('Not saved: Storage quota exceeded.');
    fireEvent.click(within(region).getByRole('button', { name: 'Export a backup' }));
    await waitFor(() => expect(storage.exportBoard).toHaveBeenCalledTimes(1));
  });

  it('explains disabled storage', () => {
    renderControls(makeMockStorage({ status: 'disabled', message: 'Browser storage is unavailable.' }));
    expect(within(screen.getByTestId('save-status')).getByRole('status')).toHaveTextContent(
      'Saving is off: Browser storage is unavailable.',
    );
  });
});

function StatusHarness(props: { status: SaveStatus }) {
  return (
    <TestViewport>
      <Controls storage={makeMockStorage({ status: props.status })} />
    </TestViewport>
  );
}
