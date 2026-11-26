import { describe, expect, it, vi } from 'vitest';
import { LIMITS, makeEmptyBoard } from '@/core';
import { TINY_PNG_DATA_URL, makeTestImageNote } from '@/core/testing';
import {
  altFromFileName,
  checkImageDataUrl,
  documentImageBytes,
  prepareImageFile,
  sniffImageMime,
} from './images';
import { JPEG_HEAD, WEBP_HEAD, fakePngDataUrl } from './test-helpers';

const PNG_BYTES = Uint8Array.from(atob(TINY_PNG_DATA_URL.split(',')[1]!), (c) => c.charCodeAt(0));
const okDecoder = vi.fn(async () => {});

function file(bytes: Uint8Array, name: string, type: string): File {
  return new File([bytes as Uint8Array<ArrayBuffer>], name, { type });
}

describe('sniffImageMime', () => {
  it('detects PNG, JPEG and WebP and rejects other content', () => {
    expect(sniffImageMime(PNG_BYTES)).toBe('image/png');
    expect(sniffImageMime(JPEG_HEAD)).toBe('image/jpeg');
    expect(sniffImageMime(WEBP_HEAD)).toBe('image/webp');
    expect(sniffImageMime(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniffImageMime(new TextEncoder().encode('GIF89a......'))).toBeNull();
    expect(sniffImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]))).toBeNull();
    expect(sniffImageMime(new Uint8Array([]))).toBeNull();
  });
});

describe('checkImageDataUrl', () => {
  it('returns the decoded size of a valid image', () => {
    const result = checkImageDataUrl(TINY_PNG_DATA_URL, 'image/png');
    expect(result).toEqual({ ok: true, value: PNG_BYTES.length });
  });

  it('rejects an image over 5 MiB', () => {
    const result = checkImageDataUrl(fakePngDataUrl(LIMITS.maxImageBytes), 'image/png');
    expect(result.ok).toBe(false);
  });
});

describe('altFromFileName', () => {
  it('builds readable alt text', () => {
    expect(altFromFileName('my_holiday-photo.2024.jpeg')).toBe('my holiday photo 2024');
    expect(altFromFileName('.png')).toBe('Photo');
    expect(altFromFileName('a\u0000b.png')).toBe('a b');
    expect(altFromFileName(`${'x'.repeat(300)}.png`).length).toBe(201);
  });
});

describe('prepareImageFile', () => {
  it('prepares a PNG as a data URL asset with alt text and checks that it decodes', async () => {
    const decode = vi.fn(async () => {});
    const result = await prepareImageFile(file(PNG_BYTES, 'red_dot.png', 'image/png'), makeEmptyBoard(), decode);
    expect(result).toEqual({
      ok: true,
      value: { dataUrl: TINY_PNG_DATA_URL, mime: 'image/png', alt: 'red dot' },
    });
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('uses the detected type when the browser gives no MIME type', async () => {
    const result = await prepareImageFile(file(JPEG_HEAD, 'x.jpg', ''), makeEmptyBoard(), okDecoder);
    expect(result.ok && result.value.mime).toBe('image/jpeg');
    expect(result.ok && result.value.dataUrl.startsWith('data:image/jpeg;base64,/9j/')).toBe(true);
  });

  it('rejects SVG, GIF and other declared types', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    for (const [bytes, type] of [
      [svg, 'image/svg+xml'],
      [PNG_BYTES, 'image/gif'],
      [PNG_BYTES, 'text/html'],
    ] as const) {
      const result = await prepareImageFile(file(bytes, 'a', type), makeEmptyBoard(), okDecoder);
      expect(result).toEqual({ ok: false, error: 'Only JPEG, PNG or WebP images can be added.' });
    }
  });

  it('rejects content that does not match the declared type or any allowed type', async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    let result = await prepareImageFile(file(svg, 'fake.png', 'image/png'), makeEmptyBoard(), okDecoder);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not a valid JPEG, PNG or WebP/);
    result = await prepareImageFile(file(JPEG_HEAD, 'x.png', 'image/png'), makeEmptyBoard(), okDecoder);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/does not match its image type/);
  });

  it('rejects empty and oversized files', async () => {
    let result = await prepareImageFile(file(new Uint8Array(), 'e.png', 'image/png'), makeEmptyBoard(), okDecoder);
    expect(result).toEqual({ ok: false, error: 'The image file is empty.' });
    const big = new Uint8Array(LIMITS.maxImageBytes + 1);
    big.set(PNG_BYTES.subarray(0, 8));
    result = await prepareImageFile(file(big, 'big.png', 'image/png'), makeEmptyBoard(), okDecoder);
    expect(result).toEqual({ ok: false, error: 'The image is larger than 5 MiB.' });
  });

  it('rejects an image that would exceed the 20 MiB board budget', async () => {
    const board = makeEmptyBoard();
    const dataUrl = fakePngDataUrl(4.9 * 1024 * 1024);
    for (let i = 0; i < 4; i += 1) {
      board.notes.push(makeTestImageNote({ id: `p${i}`, image: { dataUrl, mime: 'image/png', alt: '' } }));
    }
    expect(documentImageBytes(board)).toBeGreaterThan(19.5 * 1024 * 1024);
    const bytes = new Uint8Array(1024 * 1024);
    bytes.set(PNG_BYTES.subarray(0, 8));
    const result = await prepareImageFile(file(bytes, 'b.png', 'image/png'), board, okDecoder);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/at most 20 MiB of images/);
  });

  it('rejects an image the browser cannot decode', async () => {
    const decode = vi.fn(async () => {
      throw new Error('decode failed');
    });
    const result = await prepareImageFile(file(PNG_BYTES, 'a.png', 'image/png'), makeEmptyBoard(), decode);
    expect(result).toEqual({ ok: false, error: 'The image could not be decoded. The file may be damaged.' });
  });
});
