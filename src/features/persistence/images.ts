/**
 * Image checks shared by import validation and local photo preparation.
 * Only JPEG, PNG and WebP are accepted. No SVG, HTML or remote URLs.
 */
import { LIMITS, isImageMime, parseBase64DataUrl } from '@/core';
import type { BoardDocument, ImageAsset, ImageMime, Result } from '@/core';

/** Upper bound for image alt text. The contract sets no limit; this is a safety cap. */
export const MAX_ALT_LENGTH = 2_000;

const MIB = 1024 * 1024;

export function formatMiB(bytes: number): string {
  return `${Math.round(bytes / MIB)} MiB`;
}

/** Detect the image type from its first bytes. Returns null when the bytes match no allowed type. */
export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) {
    return 'image/png';
  }
  const riff = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
  const webp = [0x57, 0x45, 0x42, 0x50]; // "WEBP"
  if (
    bytes.length >= 12 &&
    riff.every((b, i) => bytes[i] === b) &&
    webp.every((b, i) => bytes[i + 8] === b)
  ) {
    return 'image/webp';
  }
  return null;
}

/** Exact decoded length of a canonical (length % 4 === 0) base64 string. */
function decodedLength(base64: string): number {
  if (base64.length === 0) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

/** Decoded byte size of an image data URL, or 0 when the URL has no base64 payload. */
export function imageDataBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const payload = dataUrl.length - comma - 1;
  if (payload <= 0) return 0;
  const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0;
  return Math.floor((payload * 3) / 4) - padding;
}

/** Total decoded image bytes embedded in a document. */
export function documentImageBytes(document: BoardDocument): number {
  let total = 0;
  for (const note of document.notes) {
    if (note.kind === 'image') total += imageDataBytes(note.image.dataUrl);
  }
  return total;
}

/**
 * Check the shape of an untrusted image data URL: allowed MIME, canonical base64,
 * nonzero size within the per-image limit, and a file signature that matches the MIME.
 * Returns the decoded byte size.
 */
export function checkImageDataUrl(dataUrl: string, mime: ImageMime): Result<number> {
  const parsed = parseBase64DataUrl(dataUrl);
  if (!parsed) return { ok: false, error: 'image data is not a base64 data URL' };
  if (parsed.mime !== mime) return { ok: false, error: 'image data type does not match its MIME type' };
  const { base64 } = parsed;
  if (base64.length === 0) return { ok: false, error: 'image data is empty' };
  if (base64.length % 4 !== 0) return { ok: false, error: 'image data is not valid base64' };
  const bytes = decodedLength(base64);
  if (bytes > LIMITS.maxImageBytes) {
    return { ok: false, error: `image is larger than ${formatMiB(LIMITS.maxImageBytes)}` };
  }
  let head: Uint8Array;
  try {
    head = base64ToBytes(base64.slice(0, 16));
  } catch {
    return { ok: false, error: 'image data is not valid base64' };
  }
  if (sniffImageMime(head) !== mime) {
    return { ok: false, error: 'image content does not match a JPEG, PNG or WebP file' };
  }
  return { ok: true, value: bytes };
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Make readable alt text from a file name: drop the extension and separators. */
/** Replace ASCII control characters (U+0000–U+001F, U+007F) with spaces. */
export function replaceControlChars(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    out += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  return out;
}

export function altFromFileName(name: string): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,5}$/, '');
  const cleaned = replaceControlChars(base)
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const text = cleaned.length > 0 ? cleaned : 'Photo';
  return text.length > 200 ? `${text.slice(0, 200).trimEnd()}…` : text;
}

/** Decodes image bytes to prove the browser can render them. Rejects when it cannot. */
export type ImageDecoder = (blob: Blob) => Promise<void>;

/**
 * Default decoder. Uses `createImageBitmap`, then `HTMLImageElement.decode`.
 * Fails when the environment has neither, instead of claiming success.
 */
export const defaultImageDecoder: ImageDecoder = async (blob) => {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
    return;
  }
  if (typeof Image === 'function' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      if (typeof img.decode !== 'function') throw new Error('Image decoding is not supported.');
      await img.decode();
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  throw new Error('Image decoding is not supported in this browser.');
};

export async function readFileBytes(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (result instanceof ArrayBuffer) resolve(new Uint8Array(result));
      else reject(new Error('The file could not be read.'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Prepare a local photo file as an embedded image asset.
 * Checks MIME, signature, size, the document image budget and that it decodes.
 */
export async function prepareImageFile(
  file: File,
  currentDocument: BoardDocument,
  decode: ImageDecoder,
): Promise<Result<ImageAsset>> {
  const declared = file.type.toLowerCase();
  if (declared !== '' && !isImageMime(declared)) {
    return { ok: false, error: 'Only JPEG, PNG or WebP images can be added.' };
  }
  if (file.size === 0) return { ok: false, error: 'The image file is empty.' };
  if (file.size > LIMITS.maxImageBytes) {
    return { ok: false, error: `The image is larger than ${formatMiB(LIMITS.maxImageBytes)}.` };
  }
  const used = documentImageBytes(currentDocument);
  if (used + file.size > LIMITS.maxTotalImageBytes) {
    return {
      ok: false,
      error: `This board can hold at most ${formatMiB(LIMITS.maxTotalImageBytes)} of images. Remove a photo or use a smaller image.`,
    };
  }

  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(file);
  } catch {
    return { ok: false, error: 'The image file could not be read.' };
  }
  if (bytes.length === 0) return { ok: false, error: 'The image file is empty.' };
  if (bytes.length > LIMITS.maxImageBytes) {
    return { ok: false, error: `The image is larger than ${formatMiB(LIMITS.maxImageBytes)}.` };
  }
  const sniffed = sniffImageMime(bytes);
  if (!sniffed) return { ok: false, error: 'The file is not a valid JPEG, PNG or WebP image.' };
  if (declared !== '' && declared !== sniffed) {
    return { ok: false, error: 'The file content does not match its image type.' };
  }

  try {
    await decode(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: sniffed }));
  } catch {
    return { ok: false, error: 'The image could not be decoded. The file may be damaged.' };
  }

  const dataUrl = `data:${sniffed};base64,${bytesToBase64(bytes)}`;
  return { ok: true, value: { dataUrl, mime: sniffed, alt: altFromFileName(file.name) } };
}
