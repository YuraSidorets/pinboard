/**
 * Strict parser for untrusted v1 board files (imported JSON or stored records).
 * It rebuilds a clean object from known fields only and never mutates its input.
 */
import {
  LIMITS,
  MAX_ZOOM,
  MIN_ZOOM,
  allowedPaperStyles,
  isFastenerKind,
  isHexColor,
  isImageMime,
  isMaterial,
  isPaperStyle,
} from '@/core';
import type {
  Anchor,
  Appearance,
  BoardDocument,
  BoardFile,
  Camera,
  Connection,
  Fastener,
  ImageAsset,
  Note,
  NoteBase,
  Result,
} from '@/core';
import { MAX_ALT_LENGTH, checkImageDataUrl, formatMiB, imageDataBytes, replaceControlChars } from './images';

export const BOARD_FILE_FORMAT = 'pinboard';
export const BOARD_FILE_VERSION = 1;
export const SCHEMA_VERSION = 1;
/** Safety cap for record IDs. The contract only requires strings. */
export const MAX_ID_LENGTH = 256;

export interface ParseOptions {
  /**
   * Image assets already known to be valid (by object identity). The parser skips
   * the byte checks for them and adds every image it accepts.
   */
  validatedImages?: WeakSet<ImageAsset>;
}

class InvalidBoard extends Error {}

function fail(path: string, message: string): never {
  throw new InvalidBoard(path ? `${path} ${message}` : message);
}

type Obj = Record<string, unknown>;

function isPlainObject(value: unknown): value is Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function obj(value: unknown, path: string): Obj {
  if (!isPlainObject(value)) fail(path, 'must be an object.');
  return value;
}

/** Read an own property only. Inherited or prototype keys never count. */
function field(o: Obj, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;
}

function str(o: Obj, key: string, path: string, min: number, max: number): string {
  const v = field(o, key);
  if (typeof v !== 'string') fail(`${path}.${key}`, 'must be text.');
  if (v.length < min || v.length > max) {
    fail(`${path}.${key}`, min === max ? `must be ${min} characters.` : `must be ${min}–${max} characters.`);
  }
  return v;
}

function num(o: Obj, key: string, path: string, min: number, max: number, maxExclusive = false): number {
  const v = field(o, key);
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${path}.${key}`, 'must be a finite number.');
  if (v < min || v > max || (maxExclusive && v === max)) {
    fail(`${path}.${key}`, `must be between ${min} and ${max}${maxExclusive ? ' (exclusive)' : ''}.`);
  }
  return v;
}

function color(o: Obj, key: string, path: string): string {
  const v = field(o, key);
  if (!isHexColor(v)) fail(`${path}.${key}`, 'must be a #RRGGBB color.');
  return v;
}

function id(o: Obj, key: string, path: string): string {
  return str(o, key, path, 1, MAX_ID_LENGTH);
}

function parseAppearance(value: unknown): Appearance {
  const path = 'document.appearance';
  const a = obj(value, path);
  const material = field(a, 'material');
  if (!isMaterial(material)) fail(`${path}.material`, 'must be "cork" or "magnetic".');
  const sc = obj(field(a, 'surfaceColors'), `${path}.surfaceColors`);
  return {
    material,
    surfaceColors: {
      cork: color(sc, 'cork', `${path}.surfaceColors`),
      magnetic: color(sc, 'magnetic', `${path}.surfaceColors`),
    },
    defaultPaperColor: color(a, 'defaultPaperColor', path),
    defaultTextColor: color(a, 'defaultTextColor', path),
    defaultFastenerColor: color(a, 'defaultFastenerColor', path),
    defaultStringColor: color(a, 'defaultStringColor', path),
  };
}

function parseAnchor(value: unknown, path: string): Anchor {
  const a = obj(value, path);
  return { u: num(a, 'u', path, 0, 1), v: num(a, 'v', path, 0, 1) };
}

function parseFastener(value: unknown, path: string): Fastener {
  const f = obj(value, path);
  const kind = field(f, 'kind');
  if (!isFastenerKind(kind)) fail(`${path}.kind`, 'must be "auto", "pin" or "magnet".');
  return { kind, color: color(f, 'color', path) };
}

function parseImage(value: unknown, path: string, options: ParseOptions): { image: ImageAsset; bytes: number } {
  const i = obj(value, path);
  const mime = field(i, 'mime');
  if (!isImageMime(mime)) fail(`${path}.mime`, 'must be image/jpeg, image/png or image/webp.');
  const dataUrl = field(i, 'dataUrl');
  if (typeof dataUrl !== 'string') fail(`${path}.dataUrl`, 'must be text.');
  const alt = str(i, 'alt', path, 0, MAX_ALT_LENGTH);
  const checked = checkImageDataUrl(dataUrl, mime);
  if (!checked.ok) fail(path, `is invalid: ${checked.error}.`);
  const image: ImageAsset = { dataUrl, mime, alt };
  // Remember both the input and the rebuilt object, so a later save of either skips the byte checks.
  options.validatedImages?.add(image).add(i as ImageAsset);
  return { image, bytes: checked.value };
}

function parseNote(value: unknown, path: string, options: ParseOptions): { note: Note; bytes: number } {
  const n = obj(value, path);
  const kind = field(n, 'kind');
  if (kind !== 'text' && kind !== 'image') fail(`${path}.kind`, 'must be "text" or "image".');
  const paperStyle = field(n, 'paperStyle');
  if (!isPaperStyle(paperStyle) || !allowedPaperStyles(kind).includes(paperStyle)) {
    fail(`${path}.paperStyle`, `must be one of ${allowedPaperStyles(kind).join(', ')} for a ${kind} note.`);
  }
  const base: NoteBase = {
    id: id(n, 'id', path),
    x: num(n, 'x', path, -LIMITS.coordinate, LIMITS.coordinate),
    y: num(n, 'y', path, -LIMITS.coordinate, LIMITS.coordinate),
    width: num(n, 'width', path, LIMITS.minDimension, LIMITS.maxDimension),
    height: num(n, 'height', path, LIMITS.minDimension, LIMITS.maxDimension),
    rotationDeg: num(n, 'rotationDeg', path, -180, 180, true),
    anchor: parseAnchor(field(n, 'anchor'), `${path}.anchor`),
    paperStyle,
    paperColor: color(n, 'paperColor', path),
    textColor: color(n, 'textColor', path),
    fastener: parseFastener(field(n, 'fastener'), `${path}.fastener`),
  };
  if (kind === 'text') {
    return { note: { ...base, kind: 'text', text: str(n, 'text', path, 0, LIMITS.maxTextLength) }, bytes: 0 };
  }
  const caption = str(n, 'caption', path, 0, LIMITS.maxCaptionLength);
  const rawImage = field(n, 'image');
  const known = options.validatedImages;
  if (known && isPlainObject(rawImage) && known.has(rawImage as ImageAsset)) {
    const image = rawImage as ImageAsset;
    // Already validated by identity; still re-check the cheap shape fields.
    if (!isImageMime(image.mime) || typeof image.dataUrl !== 'string' || typeof image.alt !== 'string') {
      fail(`${path}.image`, 'is invalid.');
    }
    return { note: { ...base, kind: 'image', image, caption }, bytes: imageDataBytes(image.dataUrl) };
  }
  const { image, bytes } = parseImage(rawImage, `${path}.image`, options);
  return { note: { ...base, kind: 'image', image, caption }, bytes };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

function parseConnection(value: unknown, path: string, noteIds: Set<string>): Connection {
  const c = obj(value, path);
  const from = id(c, 'from', path);
  const to = id(c, 'to', path);
  if (!noteIds.has(from)) fail(`${path}.from`, 'refers to a note that does not exist.');
  if (!noteIds.has(to)) fail(`${path}.to`, 'refers to a note that does not exist.');
  if (from === to) fail(path, 'links a note to itself.');
  return {
    id: id(c, 'id', path),
    from,
    to,
    color: color(c, 'color', path),
    width: num(c, 'width', path, LIMITS.minStringWidth, LIMITS.maxStringWidth),
    slack: num(c, 'slack', path, 0, 1),
  };
}

function parseDocument(value: unknown, options: ParseOptions): BoardDocument {
  const d = obj(value, 'document');
  const schemaVersion = field(d, 'schemaVersion');
  if (schemaVersion !== SCHEMA_VERSION) {
    if (typeof schemaVersion === 'number' && schemaVersion > SCHEMA_VERSION) {
      fail('', `The board uses schema version ${schemaVersion}, which this version of Pinboard cannot open.`);
    }
    fail('document.schemaVersion', 'must be 1.');
  }
  const docId = id(d, 'id', 'document');
  const name = str(d, 'name', 'document', LIMITS.minBoardNameLength, LIMITS.maxBoardNameLength);
  if (name.trim().length === 0) fail('document.name', 'must not be blank.');
  const appearance = parseAppearance(field(d, 'appearance'));

  const rawNotes = field(d, 'notes');
  if (!Array.isArray(rawNotes)) fail('document.notes', 'must be a list.');
  if (rawNotes.length > LIMITS.maxNotes) fail('document.notes', `has more than ${LIMITS.maxNotes} notes.`);
  const notes: Note[] = [];
  const noteIds = new Set<string>();
  let totalImageBytes = 0;
  rawNotes.forEach((raw: unknown, index) => {
    const { note, bytes } = parseNote(raw, `document.notes[${index}]`, options);
    if (noteIds.has(note.id)) fail(`document.notes[${index}].id`, `duplicates another note ID.`);
    noteIds.add(note.id);
    totalImageBytes += bytes;
    if (totalImageBytes > LIMITS.maxTotalImageBytes) {
      fail('', `The board holds more than ${formatMiB(LIMITS.maxTotalImageBytes)} of images.`);
    }
    notes.push(note);
  });

  const rawConnections = field(d, 'connections');
  if (!Array.isArray(rawConnections)) fail('document.connections', 'must be a list.');
  if (rawConnections.length > LIMITS.maxConnections) {
    fail('document.connections', `has more than ${LIMITS.maxConnections} strings.`);
  }
  const connections: Connection[] = [];
  const connectionIds = new Set<string>();
  const pairs = new Set<string>();
  rawConnections.forEach((raw: unknown, index) => {
    const path = `document.connections[${index}]`;
    const connection = parseConnection(raw, path, noteIds);
    if (connectionIds.has(connection.id)) fail(`${path}.id`, 'duplicates another string ID.');
    connectionIds.add(connection.id);
    const key = pairKey(connection.from, connection.to);
    if (pairs.has(key)) fail(path, 'duplicates another string between the same two notes.');
    pairs.add(key);
    connections.push(connection);
  });

  return { schemaVersion: 1, id: docId, name, appearance, notes, connections };
}

function parseCamera(value: unknown): Camera {
  const c = obj(value, 'camera');
  return {
    x: num(c, 'x', 'camera', -LIMITS.cameraTranslation, LIMITS.cameraTranslation),
    y: num(c, 'y', 'camera', -LIMITS.cameraTranslation, LIMITS.cameraTranslation),
    zoom: num(c, 'zoom', 'camera', MIN_ZOOM, MAX_ZOOM),
  };
}

/**
 * Validate an untrusted value as a v1 BoardFile. On success the value is a new,
 * clean object built from known fields. On failure the error explains the first problem.
 */
export function parseBoardFile(input: unknown, options: ParseOptions = {}): Result<BoardFile> {
  try {
    if (!isPlainObject(input)) fail('', 'The file is not a Pinboard board.');
    if (field(input, 'format') !== BOARD_FILE_FORMAT) fail('', 'The file is not a Pinboard board.');
    const version = field(input, 'version');
    if (version !== BOARD_FILE_VERSION) {
      if (typeof version === 'number' && Number.isFinite(version) && version > BOARD_FILE_VERSION) {
        fail('', `The file uses format version ${version}, which this version of Pinboard cannot open.`);
      }
      fail('', 'The file has an unknown format version.');
    }
    const document = parseDocument(field(input, 'document'), options);
    const camera = parseCamera(field(input, 'camera'));
    return { ok: true, value: { format: 'pinboard', version: 1, document, camera } };
  } catch (error) {
    if (error instanceof InvalidBoard) return { ok: false, error: error.message };
    if (error instanceof RangeError) return { ok: false, error: 'The board is too deeply nested or too large.' };
    throw error;
  }
}

/** Build the persisted shape from trusted store state. */
export function makeBoardFile(document: BoardDocument, camera: Camera): BoardFile {
  return {
    format: 'pinboard',
    version: 1,
    document,
    camera: { x: camera.x, y: camera.y, zoom: camera.zoom },
  };
}

/** A safe download file name from a board name. */
export function boardFileName(name: string): string {
  const base = replaceControlChars(name.normalize('NFC'))
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/[-.]+$/g, '');
  const reserved = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
  const safe = base.length === 0 || reserved.test(base) ? 'pinboard' : base;
  return `${safe}.pinboard.json`;
}
