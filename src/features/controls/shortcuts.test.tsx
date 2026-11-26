import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useBoardStore } from '@/core';
import { makeTestBoard, resetTestStore, TestViewport } from '@/core/testing';
import { Controls } from './Controls';
import { makeMockStorage, renderControls } from './testUtils';
import { isEditableTarget } from './useShortcuts';

const state = () => useBoardStore.getState();
const press = (key: string, init: KeyboardEventInit = {}, target: Element | Window = window) =>
  fireEvent.keyDown(target, { key, ...init });

beforeEach(() => {
  resetTestStore(makeTestBoard());
});

describe('keyboard shortcuts', () => {
  it('switches tools with V, H and C', () => {
    renderControls();
    press('c');
    expect(state().ui.tool).toBe('connect');
    press('H');
    expect(state().ui.tool).toBe('pan');
    press('v');
    expect(state().ui.tool).toBe('select');
  });

  it('adds a text card with N and T', () => {
    renderControls();
    press('n');
    press('t');
    expect(state().document.notes).toHaveLength(4);
  });

  it('undoes and redoes with Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y', () => {
    renderControls();
    press('n');
    expect(state().document.notes).toHaveLength(3);
    press('z', { ctrlKey: true });
    expect(state().document.notes).toHaveLength(2);
    press('Z', { metaKey: true, shiftKey: true });
    expect(state().document.notes).toHaveLength(3);
    press('z', { ctrlKey: true });
    press('y', { ctrlKey: true });
    expect(state().document.notes).toHaveLength(3);
  });

  it('deletes the selection with Delete or Backspace', () => {
    renderControls();
    act(() => state().actions.select({ kind: 'connection', id: 'ab' }));
    press('Backspace');
    expect(state().document.connections).toHaveLength(0);
    act(() => state().actions.select({ kind: 'note', id: 'a' }));
    press('Delete');
    expect(state().document.notes.map((n) => n.id)).toEqual(['b']);
    // Nothing selected: no change, no history entry.
    const past = state().history.past.length;
    press('Delete');
    expect(state().history.past).toHaveLength(past);
  });

  it('Escape cancels an unfinished connection before it clears the selection', () => {
    renderControls();
    act(() => {
      state().actions.select({ kind: 'note', id: 'b' });
      state().actions.setTool('connect');
      state().actions.chooseConnectEndpoint('a');
    });
    expect(state().ui.connectFromId).toBe('a');
    press('Escape');
    expect(state().ui.connectFromId).toBeNull();
    expect(state().ui.selection).toEqual({ kind: 'note', id: 'b' });
    press('Escape');
    expect(state().ui.selection).toBeNull();
  });

  it('fits with F and Shift+1, resets zoom with 0 and Ctrl+0, zooms with + and -', () => {
    renderControls();
    press('+');
    expect(state().ui.camera.zoom).toBeCloseTo(1.25);
    press('-');
    press('-');
    expect(state().ui.camera.zoom).toBeCloseTo(0.8);
    press('0');
    expect(state().ui.camera.zoom).toBe(1);
    press('f');
    const fitted = state().ui.camera;
    expect(fitted).not.toEqual({ x: 0, y: 0, zoom: 1 });
    act(() => state().actions.setCamera({ x: 0, y: 0, zoom: 3 }));
    press('!', { shiftKey: true, code: 'Digit1' });
    expect(state().ui.camera).toEqual(fitted);
    press('0', { ctrlKey: true });
    expect(state().ui.camera.zoom).toBe(1);
    expect(state().history.past).toHaveLength(0);
  });

  it('ignores shortcuts from editable targets', () => {
    const { container } = renderControls();
    const host = container.ownerDocument;
    const editor = host.createElement('div');
    editor.setAttribute('data-board-editor', '');
    const child = host.createElement('span');
    editor.appendChild(child);
    const editable = host.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const textarea = host.createElement('textarea');
    host.body.append(editor, editable, textarea);

    act(() => state().actions.select({ kind: 'note', id: 'a' }));
    for (const target of [screen.getByLabelText('Board name'), child, editable, textarea]) {
      press('c', {}, target);
      press('n', {}, target);
      press('Delete', {}, target);
      press('Backspace', {}, target);
      press('z', { ctrlKey: true }, target);
    }
    expect(state().ui.tool).toBe('select');
    expect(state().document.notes).toHaveLength(2);
    expect(state().history.past).toHaveLength(0);
    editor.remove();
    editable.remove();
    textarea.remove();
  });

  it('ignores shortcuts while a note is being edited', () => {
    renderControls();
    act(() => state().actions.setEditingNote('a'));
    press('c');
    press('Delete');
    expect(state().ui.tool).toBe('select');
    expect(state().document.notes).toHaveLength(2);
  });

  it('ignores shortcuts while a confirmation dialog is open', () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Board menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'New empty board…' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    press('c');
    press('n');
    press('z', { ctrlKey: true });
    expect(state().ui.tool).toBe('select');
    expect(state().document.notes).toHaveLength(2);
  });

  it('does not handle Space (the viewport owns it) or events already handled', () => {
    renderControls();
    const space = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    window.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    const handled = new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(state().ui.tool).toBe('select');
  });

  it('removes its listener on unmount', () => {
    const { unmount } = render(
      <TestViewport>
        <Controls storage={makeMockStorage()} />
      </TestViewport>,
    );
    unmount();
    press('c');
    expect(state().ui.tool).toBe('select');
  });
});

describe('isEditableTarget', () => {
  it('recognizes inputs, selects, contenteditable and board editors', () => {
    const input = document.createElement('input');
    const select = document.createElement('select');
    const button = document.createElement('button');
    const off = document.createElement('div');
    off.setAttribute('contenteditable', 'false');
    expect(isEditableTarget(input)).toBe(true);
    expect(isEditableTarget(select)).toBe(true);
    expect(isEditableTarget(button)).toBe(false);
    expect(isEditableTarget(off)).toBe(false);
    expect(isEditableTarget(window)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
