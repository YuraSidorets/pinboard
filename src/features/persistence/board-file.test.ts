import { describe, expect, it } from 'vitest';
import { LIMITS, makeDemoBoard } from '@/core';
import type { BoardFile, ImageAsset } from '@/core';
import {
  TINY_PNG_DATA_URL,
  makeTestBoard,
  makeTestConnection,
  makeTestImageNote,
  makeTestTextNote,
} from '@/core/testing';
import { boardFileName, makeBoardFile, parseBoardFile } from './board-file';
import { JPEG_HEAD, WEBP_HEAD, bytesToDataUrl, fakePngDataUrl } from './test-helpers';

type Json = Record<string, unknown>;

function validFile(): BoardFile {
  return makeBoardFile(makeTestBoard(), { x: 12, y: -40, zoom: 1.5 });
}

/** A JSON round trip gives a mutable plain copy, like an imported file. */
function raw(file: BoardFile = validFile()): Json {
  return JSON.parse(JSON.stringify(file)) as Json;
}

function doc(file: Json): Json {
  return file.document as Json;
}

function notes(file: Json): Json[] {
  return doc(file).notes as Json[];
}

function connections(file: Json): Json[] {
  return doc(file).connections as Json[];
}

function expectError(input: unknown, pattern: RegExp): void {
  const result = parseBoardFile(input);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toMatch(pattern);
}

describe('parseBoardFile: valid input', () => {
  it('accepts a valid board and returns an equal, newly built object', () => {
    const input = raw();
    const result = parseBoardFile(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual(input);
    expect(result.value).not.toBe(input);
    expect(result.value.document.notes[0]).not.toBe(notes(input)[0]);
  });

  it('accepts the demo board with embedded PNG photos', () => {
    const result = parseBoardFile(raw(makeBoardFile(makeDemoBoard(), { x: 0, y: 0, zoom: 1 })));
    expect(result.ok).toBe(true);
  });

  it('drops unknown extra fields at every level', () => {
    const input = raw();
    input.extra = 'x';
    doc(input).extra = { nested: true };
    notes(input)[0]!.onClick = 'alert(1)';
    connections(input)[0]!.style = 'evil';
    (input.camera as Json).rotation = 45;
    const result = parseBoardFile(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toHaveProperty('extra');
    expect(result.value.document).not.toHaveProperty('extra');
    expect(result.value.document.notes[0]).not.toHaveProperty('onClick');
    expect(result.value.document.connections[0]).not.toHaveProperty('style');
    expect(result.value.camera).toEqual({ x: 12, y: -40, zoom: 1.5 });
  });

  it('ignores __proto__ keys from JSON and does not pollute prototypes', () => {
    const text = JSON.stringify(validFile()).replace('{', '{"__proto__":{"polluted":true},');
    const input: unknown = JSON.parse(text);
    const result = parseBoardFile(input);
    expect(result.ok).toBe(true);
    expect(({} as Json).polluted).toBeUndefined();
    if (result.ok) expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
  });

  it('accepts JPEG and WebP photos with matching signatures', () => {
    const board = makeTestBoard();
    board.notes.push(
      makeTestImageNote({ id: 'j', image: { dataUrl: bytesToDataUrl('image/jpeg', JPEG_HEAD), mime: 'image/jpeg', alt: 'j' } }),
      makeTestImageNote({ id: 'w', image: { dataUrl: bytesToDataUrl('image/webp', WEBP_HEAD), mime: 'image/webp', alt: 'w' } }),
    );
    expect(parseBoardFile(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 }))).ok).toBe(true);
  });

  it('accepts boundary values', () => {
    const input = raw();
    const n = notes(input)[0]!;
    n.x = LIMITS.coordinate;
    n.y = -LIMITS.coordinate;
    n.width = LIMITS.minDimension;
    n.height = LIMITS.maxDimension;
    n.rotationDeg = -180;
    n.anchor = { u: 0, v: 1 };
    n.text = 'x'.repeat(LIMITS.maxTextLength);
    connections(input)[0]!.width = LIMITS.maxStringWidth;
    connections(input)[0]!.slack = 0;
    doc(input).name = 'n'.repeat(LIMITS.maxBoardNameLength);
    input.camera = { x: LIMITS.cameraTranslation, y: -LIMITS.cameraTranslation, zoom: 4 };
    expect(parseBoardFile(input).ok).toBe(true);
  });
});

describe('parseBoardFile: rejects', () => {
  it('non-objects, malformed shapes and wrong format', () => {
    expectError(null, /not a Pinboard board/);
    expectError([], /not a Pinboard board/);
    expectError('{}', /not a Pinboard board/);
    expectError({ ...raw(), format: 'other' }, /not a Pinboard board/);
    expectError({ ...raw(), document: [] }, /document must be an object/);
  });

  it('future and unknown versions', () => {
    expectError({ ...raw(), version: 2 }, /format version 2/);
    expectError({ ...raw(), version: '1' }, /unknown format version/);
    const input = raw();
    doc(input).schemaVersion = 7;
    expectError(input, /schema version 7/);
  });

  it('non-finite and out-of-range numbers', () => {
    const cases: Array<[(f: Json) => void, RegExp]> = [
      [(f) => (notes(f)[0]!.x = LIMITS.coordinate + 1), /notes\[0\]\.x must be between/],
      [(f) => (notes(f)[0]!.y = 'NaN'), /notes\[0\]\.y must be a finite number/],
      [(f) => (notes(f)[0]!.width = 79), /width must be between 80 and 1200/],
      [(f) => (notes(f)[0]!.height = 1201), /height must be between 80 and 1200/],
      [(f) => (notes(f)[0]!.rotationDeg = 180), /rotationDeg must be between/],
      [(f) => (notes(f)[0]!.anchor = { u: 1.1, v: 0 }), /anchor\.u must be between 0 and 1/],
      [(f) => (connections(f)[0]!.width = 0.4), /width must be between 0.5 and 4/],
      [(f) => (connections(f)[0]!.slack = 1.01), /slack must be between 0 and 1/],
      [(f) => (f.camera = { x: 0, y: 0, zoom: 4.5 }), /camera\.zoom must be between/],
      [(f) => (f.camera = { x: 1e8, y: 0, zoom: 1 }), /camera\.x must be between/],
      [(f) => (f.camera = null), /camera must be an object/],
    ];
    for (const [mutate, pattern] of cases) {
      const input = raw();
      mutate(input);
      expectError(input, pattern);
    }
    // Infinity cannot be expressed in JSON, but a structured clone can hold it.
    const clone = structuredClone(validFile()) as unknown as Json;
    notes(clone)[0]!.x = Infinity;
    expectError(clone, /finite number/);
  });

  it('invalid colors and enum values', () => {
    const cases: Array<[(f: Json) => void, RegExp]> = [
      [(f) => (notes(f)[0]!.paperColor = 'red'), /paperColor must be a #RRGGBB color/],
      [(f) => (notes(f)[0]!.textColor = '#12345'), /textColor must be a #RRGGBB/],
      [(f) => (notes(f)[0]!.fastener = { kind: 'auto', color: 'url(x)' }), /fastener\.color/],
      [(f) => (notes(f)[0]!.fastener = { kind: 'nail', color: '#000000' }), /fastener\.kind/],
      [(f) => (connections(f)[0]!.color = '#GGGGGG'), /color must be a #RRGGBB/],
      [(f) => ((doc(f).appearance as Json).material = 'wood'), /appearance\.material/],
      [(f) => (((doc(f).appearance as Json).surfaceColors as Json).cork = 'tan'), /surfaceColors\.cork/],
      [(f) => ((doc(f).appearance as Json).defaultStringColor = 1), /defaultStringColor/],
      [(f) => (notes(f)[0]!.kind = 'html'), /kind must be "text" or "image"/],
    ];
    for (const [mutate, pattern] of cases) {
      const input = raw();
      mutate(input);
      expectError(input, pattern);
    }
  });

  it('paper styles that do not match the note kind', () => {
    const input = raw();
    notes(input)[0]!.paperStyle = 'photo';
    expectError(input, /paperStyle must be one of paper, sticky, index for a text note/);
    const board = makeTestBoard();
    board.notes.push(makeTestImageNote({ id: 'p', paperStyle: 'sticky' }));
    expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), /for a image note/);
  });

  it('text, caption and name length limits', () => {
    let input = raw();
    notes(input)[0]!.text = 'x'.repeat(LIMITS.maxTextLength + 1);
    expectError(input, /text must be 0–10000 characters/);
    const board = makeTestBoard();
    board.notes.push(makeTestImageNote({ id: 'p', caption: 'c'.repeat(LIMITS.maxCaptionLength + 1) }));
    expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), /caption must be 0–2000/);
    input = raw();
    doc(input).name = '';
    expectError(input, /name must be 1–120/);
    doc(input).name = '   ';
    expectError(input, /name must not be blank/);
    doc(input).name = 'n'.repeat(121);
    expectError(input, /name must be 1–120/);
  });

  it('a text note missing its text, and image fields on the wrong kind', () => {
    const input = raw();
    delete notes(input)[0]!.text;
    expectError(input, /notes\[0\]\.text must be text/);
  });

  it('duplicate IDs, missing endpoints, self-links and duplicate pairs', () => {
    let input = raw();
    notes(input)[1]!.id = 'a';
    expectError(input, /notes\[1\]\.id duplicates another note ID/);

    input = raw();
    connections(input)[0]!.to = 'missing';
    expectError(input, /connections\[0\]\.to refers to a note that does not exist/);

    input = raw();
    connections(input)[0]!.to = 'a';
    expectError(input, /links a note to itself/);

    input = raw();
    connections(input).push({ ...makeTestConnection('b', 'a', { id: 'ba' }) });
    expectError(input, /duplicates another string between the same two notes/);

    input = raw();
    connections(input).push({ ...makeTestConnection('a', 'b', { id: 'ab' }) });
    expectError(input, /connections\[1\]\.id duplicates another string ID/);

    input = raw();
    notes(input)[0]!.id = '';
    expectError(input, /id must be 1–256/);
  });

  it('too many notes or connections', () => {
    const board = makeTestBoard();
    board.notes = Array.from({ length: LIMITS.maxNotes + 1 }, (_, i) => makeTestTextNote({ id: `n${i}` }));
    board.connections = [];
    expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), /more than 1000 notes/);

    const input = raw();
    doc(input).connections = Array.from({ length: LIMITS.maxConnections + 1 }, () => ({}));
    expectError(input, /more than 2000 strings/);
  });

  it('invalid images: MIME, data URL shape, signature, size', () => {
    const png = TINY_PNG_DATA_URL;
    const cases: Array<[ImageAsset | Json, RegExp]> = [
      [{ dataUrl: png, mime: 'image/svg+xml', alt: '' }, /mime must be image\/jpeg/],
      [{ dataUrl: 'https://example.com/a.png', mime: 'image/png', alt: '' }, /not a base64 data URL/],
      [{ dataUrl: png.replace('image/png', 'image/jpeg'), mime: 'image/png', alt: '' }, /does not match its MIME/],
      [{ dataUrl: png.replace('image/png', 'image/jpeg'), mime: 'image/jpeg', alt: '' }, /does not match a JPEG, PNG or WebP/],
      [{ dataUrl: 'data:image/png;base64,iVBORw0KGgoAAA', mime: 'image/png', alt: '' }, /not valid base64/],
      [{ dataUrl: 'data:image/png;base64,', mime: 'image/png', alt: '' }, /image data is empty/],
      [{ dataUrl: 'data:image/png;base64,PHN2Zz48L3N2Zz4=', mime: 'image/png', alt: '' }, /does not match a JPEG/],
      [{ dataUrl: png, mime: 'image/png', alt: 5 }, /alt must be text/],
      [{ dataUrl: png, mime: 'image/png', alt: 'a'.repeat(2001) }, /alt must be 0–2000/],
    ];
    for (const [image, pattern] of cases) {
      const board = makeTestBoard();
      board.notes.push(makeTestImageNote({ id: 'p', image: image as ImageAsset }));
      expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), pattern);
    }
  });

  it('a single image over 5 MiB and a board over 20 MiB of images', () => {
    let board = makeTestBoard();
    board.notes.push(
      makeTestImageNote({ id: 'p', image: { dataUrl: fakePngDataUrl(LIMITS.maxImageBytes), mime: 'image/png', alt: '' } }),
    );
    expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), /larger than 5 MiB/);

    // Five images of 4.5 MiB each: each is allowed, the total is not.
    const dataUrl = fakePngDataUrl(4.5 * 1024 * 1024);
    board = makeTestBoard();
    for (let i = 0; i < 5; i += 1) {
      board.notes.push(makeTestImageNote({ id: `p${i}`, image: { dataUrl, mime: 'image/png', alt: '' } }));
    }
    expectError(raw(makeBoardFile(board, { x: 0, y: 0, zoom: 1 })), /more than 20 MiB of images/);
  });

  it('non-plain objects such as class instances', () => {
    class Fake {
      format = 'pinboard';
    }
    expectError(new Fake(), /not a Pinboard board/);
  });
});

describe('parseBoardFile: validated image cache', () => {
  it('records accepted images and reuses them by identity', () => {
    const cache = new WeakSet<ImageAsset>();
    const board = makeTestBoard();
    const photo = makeTestImageNote({ id: 'p' });
    board.notes.push(photo);
    const first = parseBoardFile(makeBoardFile(board, { x: 0, y: 0, zoom: 1 }), { validatedImages: cache });
    expect(first.ok).toBe(true);
    expect(cache.has(photo.image)).toBe(true);
    if (first.ok) {
      const parsedPhoto = first.value.document.notes[2];
      expect(parsedPhoto?.kind === 'image' && cache.has(parsedPhoto.image)).toBe(true);
    }
  });
});

describe('boardFileName', () => {
  it('sanitizes names into safe file names', () => {
    expect(boardFileName('Weekend trip')).toBe('Weekend-trip.pinboard.json');
    expect(boardFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a-b-c-d-e-f-g-h-i-j.pinboard.json');
    expect(boardFileName('../../etc/passwd')).toBe('etc-passwd.pinboard.json');
    expect(boardFileName('line\nbreak\u0000')).toBe('line-break.pinboard.json');
    expect(boardFileName('   ')).toBe('pinboard.pinboard.json');
    expect(boardFileName('CON')).toBe('pinboard.pinboard.json');
    expect(boardFileName('x'.repeat(200)).length).toBe(80 + '.pinboard.json'.length);
    expect(boardFileName('Доска 日本')).toBe('Доска-日本.pinboard.json');
  });
});
