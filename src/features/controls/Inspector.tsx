/**
 * Right-side panels: note inspector, string inspector and board settings.
 * Every edit goes through a validated store command; no DOM styles are written.
 */
import type { ReactNode } from 'react';
import { useId, useRef } from 'react';
import {
  allowedPaperStyles,
  LIMITS,
  notify,
  resolveFastener,
  useBoardActions,
  useBoardStore,
} from '@/core';
import type {
  ConnectionId,
  ConnectionPatch,
  FastenerKind,
  Material,
  NoteId,
  NotePatch,
  PaperStyle,
  Result,
} from '@/core';
import { ColorField, NumberField } from './fields';
import { Icon } from './icons';
import { useIsolatedEvents } from './useIsolatedEvents';

const PAPER_STYLE_LABELS: Record<PaperStyle, string> = {
  paper: 'Plain paper',
  sticky: 'Sticky note',
  index: 'Index card',
  photo: 'Photo card',
};

const MATERIAL_LABELS: Record<Material, string> = {
  cork: 'Cork',
  magnetic: 'Magnetic whiteboard',
};

function report(result: Result): Result {
  if (!result.ok) notify(result.error, 'error');
  return result;
}

function Panel(props: { title: string; onClose(): void; children: ReactNode; testId: string }) {
  const headingId = useId();
  const ref = useRef<HTMLElement>(null);
  useIsolatedEvents(ref);
  return (
    <aside ref={ref} className="ctl-panel" data-board-ui data-testid={props.testId} aria-labelledby={headingId}>
      <header className="ctl-panel__header">
        <h2 id={headingId} className="ctl-panel__title">
          {props.title}
        </h2>
        <button
          type="button"
          className="ctl-icon-button"
          aria-label={`Close ${props.title.toLowerCase()}`}
          title="Close (Esc)"
          onClick={props.onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      <div className="ctl-panel__body">{props.children}</div>
    </aside>
  );
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <fieldset className="ctl-section">
      <legend className="ctl-section__title">{props.title}</legend>
      {props.children}
    </fieldset>
  );
}

function SelectField<T extends string>(props: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
}) {
  const id = useId();
  return (
    <div className="ctl-field">
      <label className="ctl-field__label" htmlFor={id}>
        {props.label}
      </label>
      <select
        id={id}
        className="ctl-input ctl-select"
        value={props.value}
        onChange={(event) => {
          const next = props.options.find((o) => o.value === event.target.value);
          if (next) props.onChange(next.value);
        }}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function NoteInspector(props: { id: NoteId; onClose(): void }) {
  const { id } = props;
  const note = useBoardStore((s) => s.document.notes.find((n) => n.id === id));
  const material = useBoardStore((s) => s.document.appearance.material);
  const actions = useBoardActions();
  if (!note) return null;

  const update = (patch: NotePatch) => report(actions.updateNote(id, patch));
  const resolved = resolveFastener('auto', material) === 'pin' ? 'pushpin' : 'magnet';
  const fastenerOptions: { value: FastenerKind; label: string }[] = [
    { value: 'auto', label: `Automatic (${resolved})` },
    { value: 'pin', label: 'Pushpin' },
    { value: 'magnet', label: 'Magnet' },
  ];
  const title = note.kind === 'text' ? 'Text card' : 'Photo card';

  return (
    <Panel title={title} onClose={props.onClose} testId="note-inspector">
      <Section title="Paper">
        <SelectField
          label="Paper style"
          value={note.paperStyle}
          options={allowedPaperStyles(note.kind).map((s) => ({ value: s, label: PAPER_STYLE_LABELS[s] }))}
          onChange={(paperStyle) => update({ paperStyle })}
        />
        <ColorField label="Paper color" value={note.paperColor} onCommit={(paperColor) => update({ paperColor })} />
        <ColorField label="Text color" value={note.textColor} onCommit={(textColor) => update({ textColor })} />
      </Section>
      <Section title="Fastener">
        <SelectField
          label="Fastener type"
          value={note.fastener.kind}
          options={fastenerOptions}
          onChange={(kind) => update({ fastener: { kind, color: note.fastener.color } })}
        />
        <ColorField
          label="Fastener color"
          value={note.fastener.color}
          onCommit={(color) => update({ fastener: { kind: note.fastener.kind, color } })}
        />
      </Section>
      <Section title="Size and position">
        <div className="ctl-grid">
          <NumberField
            label="Width"
            unit="px"
            value={note.width}
            min={LIMITS.minDimension}
            max={LIMITS.maxDimension}
            onCommit={(width) => update({ width })}
          />
          <NumberField
            label="Height"
            unit="px"
            value={note.height}
            min={LIMITS.minDimension}
            max={LIMITS.maxDimension}
            onCommit={(height) => update({ height })}
          />
          <NumberField
            label="Rotation"
            unit="°"
            value={note.rotationDeg}
            min={-180}
            max={180}
            decimals={1}
            onCommit={(rotationDeg) => update({ rotationDeg })}
          />
          <span aria-hidden="true" />
          <NumberField
            label="X"
            unit="px"
            value={note.x}
            min={-LIMITS.coordinate}
            max={LIMITS.coordinate}
            onCommit={(x) => update({ x })}
          />
          <NumberField
            label="Y"
            unit="px"
            value={note.y}
            min={-LIMITS.coordinate}
            max={LIMITS.coordinate}
            onCommit={(y) => update({ y })}
          />
        </div>
      </Section>
      <div className="ctl-panel__actions">
        <button type="button" className="ctl-button" onClick={() => report(actions.bringToFront(id))}>
          <Icon name="front" />
          Bring to front
        </button>
        <button
          type="button"
          className="ctl-button ctl-button--danger"
          title="Delete card (Delete)"
          onClick={() => {
            actions.select({ kind: 'note', id });
            report(actions.removeSelected());
          }}
        >
          <Icon name="trash" />
          Delete card
        </button>
      </div>
    </Panel>
  );
}

export function ConnectionInspector(props: { id: ConnectionId; onClose(): void }) {
  const { id } = props;
  const connection = useBoardStore((s) => s.document.connections.find((c) => c.id === id));
  const actions = useBoardActions();
  if (!connection) return null;

  const update = (patch: ConnectionPatch) => report(actions.updateConnection(id, patch));

  return (
    <Panel title="String" onClose={props.onClose} testId="string-inspector">
      <Section title="Yarn">
        <ColorField label="String color" value={connection.color} onCommit={(color) => update({ color })} />
        <div className="ctl-grid">
          <NumberField
            label="Thickness"
            unit="px"
            value={connection.width}
            min={LIMITS.minStringWidth}
            max={LIMITS.maxStringWidth}
            step={0.25}
            decimals={2}
            onCommit={(width) => update({ width })}
          />
          <NumberField
            label="Slack"
            unit="0–1"
            value={connection.slack}
            min={0}
            max={1}
            step={0.05}
            decimals={2}
            onCommit={(slack) => update({ slack })}
          />
        </div>
      </Section>
      <div className="ctl-panel__actions">
        <button
          type="button"
          className="ctl-button ctl-button--danger"
          title="Delete string (Delete)"
          onClick={() => {
            actions.select({ kind: 'connection', id });
            report(actions.removeSelected());
          }}
        >
          <Icon name="trash" />
          Delete string
        </button>
      </div>
    </Panel>
  );
}

export function BoardSettings(props: { onClose(): void }) {
  const appearance = useBoardStore((s) => s.document.appearance);
  const actions = useBoardActions();
  const material = appearance.material;

  return (
    <Panel title="Board settings" onClose={props.onClose} testId="board-settings">
      <Section title="Surface">
        <div className="ctl-segmented" role="group" aria-label="Board material">
          {(['cork', 'magnetic'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className="ctl-segmented__option"
              aria-pressed={material === m}
              onClick={() => report(actions.updateAppearance({ material: m }))}
            >
              {MATERIAL_LABELS[m]}
            </button>
          ))}
        </div>
        <ColorField
          key={material}
          label={material === 'cork' ? 'Cork tint' : 'Whiteboard tint'}
          value={appearance.surfaceColors[material]}
          onCommit={(color) => report(actions.setSurfaceColor(material, color))}
        />
      </Section>
      <Section title="Defaults for new items">
        <p className="ctl-hint">These colors apply to cards and strings you add later. Existing items keep their colors.</p>
        <ColorField
          label="Default paper color"
          value={appearance.defaultPaperColor}
          onCommit={(c) => report(actions.updateAppearance({ defaultPaperColor: c }))}
        />
        <ColorField
          label="Default text color"
          value={appearance.defaultTextColor}
          onCommit={(c) => report(actions.updateAppearance({ defaultTextColor: c }))}
        />
        <ColorField
          label="Default fastener color"
          value={appearance.defaultFastenerColor}
          onCommit={(c) => report(actions.updateAppearance({ defaultFastenerColor: c }))}
        />
        <ColorField
          label="Default string color"
          value={appearance.defaultStringColor}
          onCommit={(c) => report(actions.updateAppearance({ defaultStringColor: c }))}
        />
      </Section>
    </Panel>
  );
}
