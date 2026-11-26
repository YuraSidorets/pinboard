import { DEMO_LANDSCAPE_PNG, DEMO_MAP_PNG } from './demo-images';
import type {
  Anchor,
  Appearance,
  BoardDocument,
  Camera,
  Connection,
  ImageNote,
  Note,
  TextNote,
} from './types';

// ---------------------------------------------------------------------------
// Defaults (§3)
// ---------------------------------------------------------------------------

export const DEFAULT_CAMERA: Readonly<Camera> = Object.freeze({ x: 0, y: 0, zoom: 1 });

export const DEFAULT_PAPER_COLOR = '#FFF4D6';
export const DEFAULT_TEXT_COLOR = '#292724';
export const DEFAULT_FASTENER_COLOR = '#B72E36';
export const DEFAULT_STRING_COLOR = '#B52C39';
export const DEFAULT_CORK_COLOR = '#B68A56';
export const DEFAULT_MAGNETIC_COLOR = '#E5E7E8';

export const DEFAULT_TEXT_NOTE_SIZE = Object.freeze({ width: 240, height: 160 });
export const DEFAULT_IMAGE_NOTE_SIZE = Object.freeze({ width: 260, height: 240 });
export const DEFAULT_ANCHOR: Readonly<Anchor> = Object.freeze({ u: 0.5, v: 0.08 });
export const DEFAULT_STRING_WIDTH = 1.5;
export const DEFAULT_STRING_SLACK = 0.25;
export const DEFAULT_BOARD_NAME = 'Untitled board';

// ---------------------------------------------------------------------------
// Invariant limits (§4)
// ---------------------------------------------------------------------------

export const LIMITS = Object.freeze({
  coordinate: 1_000_000,
  minDimension: 80,
  maxDimension: 1200,
  cameraTranslation: 10_000_000,
  maxTextLength: 10_000,
  maxCaptionLength: 2_000,
  minBoardNameLength: 1,
  maxBoardNameLength: 120,
  minStringWidth: 0.5,
  maxStringWidth: 4,
  maxNotes: 1_000,
  maxConnections: 2_000,
  maxImageBytes: 5 * 1024 * 1024,
  maxTotalImageBytes: 20 * 1024 * 1024,
  maxImportBytes: 32 * 1024 * 1024,
  maxHistory: 50,
});

export function makeDefaultAppearance(): Appearance {
  return {
    material: 'cork',
    surfaceColors: { cork: DEFAULT_CORK_COLOR, magnetic: DEFAULT_MAGNETIC_COLOR },
    defaultPaperColor: DEFAULT_PAPER_COLOR,
    defaultTextColor: DEFAULT_TEXT_COLOR,
    defaultFastenerColor: DEFAULT_FASTENER_COLOR,
    defaultStringColor: DEFAULT_STRING_COLOR,
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

/** Trusted fixture: a new empty cork board. */
export function makeEmptyBoard(name: string = DEFAULT_BOARD_NAME): BoardDocument {
  return {
    schemaVersion: 1,
    id: newId(),
    name,
    appearance: makeDefaultAppearance(),
    notes: [],
    connections: [],
  };
}

// ---------------------------------------------------------------------------
// Demo board (trusted fixture, original embedded images)
// ---------------------------------------------------------------------------

function textNote(
  partial: Pick<TextNote, 'x' | 'y' | 'text'> & Partial<TextNote>,
): TextNote {
  return {
    id: newId(),
    kind: 'text',
    width: DEFAULT_TEXT_NOTE_SIZE.width,
    height: DEFAULT_TEXT_NOTE_SIZE.height,
    rotationDeg: 0,
    anchor: { ...DEFAULT_ANCHOR },
    paperStyle: 'paper',
    paperColor: DEFAULT_PAPER_COLOR,
    textColor: DEFAULT_TEXT_COLOR,
    fastener: { kind: 'auto', color: DEFAULT_FASTENER_COLOR },
    ...partial,
  };
}

function imageNote(
  partial: Pick<ImageNote, 'x' | 'y' | 'image' | 'caption'> & Partial<ImageNote>,
): ImageNote {
  return {
    id: newId(),
    kind: 'image',
    width: DEFAULT_IMAGE_NOTE_SIZE.width,
    height: DEFAULT_IMAGE_NOTE_SIZE.height,
    rotationDeg: 0,
    anchor: { ...DEFAULT_ANCHOR },
    paperStyle: 'photo',
    paperColor: '#FBFAF6',
    textColor: DEFAULT_TEXT_COLOR,
    fastener: { kind: 'auto', color: DEFAULT_FASTENER_COLOR },
    ...partial,
  };
}

function link(from: Note, to: Note, partial: Partial<Connection> = {}): Connection {
  return {
    id: newId(),
    from: from.id,
    to: to.id,
    color: DEFAULT_STRING_COLOR,
    width: DEFAULT_STRING_WIDTH,
    slack: DEFAULT_STRING_SLACK,
    ...partial,
  };
}

/** Trusted fixture: small demo with text and photo cards and four connections. */
export function makeDemoBoard(): BoardDocument {
  const goal = textNote({
    x: -380,
    y: -250,
    rotationDeg: -2.5,
    paperStyle: 'index',
    paperColor: '#FBF8EF',
    text: 'Weekend trip\n\nPlan the route, the stops and what to bring.',
  });
  const route = imageNote({
    x: 40,
    y: -300,
    rotationDeg: 3,
    image: { dataUrl: DEMO_MAP_PNG, mime: 'image/png', alt: 'Hand-drawn street map with a ring marker' },
    caption: 'Old town route',
    fastener: { kind: 'auto', color: '#2F5D8A' },
  });
  const view = imageNote({
    x: 380,
    y: 20,
    width: 280,
    height: 250,
    rotationDeg: -4,
    image: { dataUrl: DEMO_LANDSCAPE_PNG, mime: 'image/png', alt: 'Hills at dusk under an orange sky' },
    caption: 'Lookout at sunset',
  });
  const packing = textNote({
    x: -330,
    y: 60,
    rotationDeg: 1.5,
    paperStyle: 'sticky',
    paperColor: '#FCE98B',
    text: 'Bring:\n- rain jacket\n- camera\n- trail snacks',
    fastener: { kind: 'auto', color: '#3E7D4F' },
  });
  const timing = textNote({
    x: 30,
    y: 120,
    width: 220,
    height: 150,
    rotationDeg: -1,
    text: 'Leave 8:00\nLunch by the river\nSunset 19:40',
  });
  return {
    schemaVersion: 1,
    id: newId(),
    name: 'Demo: weekend trip',
    appearance: makeDefaultAppearance(),
    notes: [goal, route, view, packing, timing],
    connections: [
      link(goal, route),
      link(route, view, { slack: 0.4 }),
      link(goal, packing, { color: '#2F5D8A' }),
      link(timing, view, { width: 2 }),
    ],
  };
}
