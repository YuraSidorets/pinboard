/** Small shared validators used by the store and available to features. */
import type { FastenerKind, ImageMime, Material, Note, PaperStyle, Tool } from './types';

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_RE.test(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export const MATERIALS: readonly Material[] = ['cork', 'magnetic'];
export const FASTENER_KINDS: readonly FastenerKind[] = ['auto', 'pin', 'magnet'];
export const PAPER_STYLES: readonly PaperStyle[] = ['paper', 'sticky', 'index', 'photo'];
export const TOOLS: readonly Tool[] = ['select', 'pan', 'connect'];
export const IMAGE_MIMES: readonly ImageMime[] = ['image/jpeg', 'image/png', 'image/webp'];

export const TEXT_PAPER_STYLES: readonly PaperStyle[] = ['paper', 'sticky', 'index'];
export const IMAGE_PAPER_STYLES: readonly PaperStyle[] = ['photo', 'paper', 'index'];

export function isMaterial(value: unknown): value is Material {
  return typeof value === 'string' && (MATERIALS as readonly string[]).includes(value);
}
export function isFastenerKind(value: unknown): value is FastenerKind {
  return typeof value === 'string' && (FASTENER_KINDS as readonly string[]).includes(value);
}
export function isPaperStyle(value: unknown): value is PaperStyle {
  return typeof value === 'string' && (PAPER_STYLES as readonly string[]).includes(value);
}
export function isImageMime(value: unknown): value is ImageMime {
  return typeof value === 'string' && (IMAGE_MIMES as readonly string[]).includes(value);
}

/** Paper styles allowed for a note kind (§4). */
export function allowedPaperStyles(kind: Note['kind']): readonly PaperStyle[] {
  return kind === 'text' ? TEXT_PAPER_STYLES : IMAGE_PAPER_STYLES;
}

/** Decoded byte length of a base64 data URL payload (no decoding performed). */
export function base64DecodedLength(base64: string): number {
  const len = base64.length;
  if (len === 0) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((len * 3) / 4) - padding;
}

/** Split `data:<mime>;base64,<payload>`; null if the shape does not match. */
export function parseBase64DataUrl(dataUrl: string): { mime: string; base64: string } | null {
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
  if (!match) return null;
  return { mime: match[1]!, base64: match[2]! };
}
