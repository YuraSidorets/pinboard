import type { Note, PaperStyle } from '@/core';

const STYLE_NAMES: Record<PaperStyle, string> = {
  paper: 'Paper note',
  sticky: 'Sticky note',
  index: 'Index card',
  photo: 'Photo',
};

const MAX_LABEL_TEXT = 80;

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > MAX_LABEL_TEXT ? `${flat.slice(0, MAX_LABEL_TEXT - 1)}…` : flat;
}

/** Accessible name for a card, based on its content and style. */
export function noteLabel(note: Note): string {
  if (note.kind === 'text') {
    const body = excerpt(note.text);
    return `${STYLE_NAMES[note.paperStyle]}: ${body || 'empty'}`;
  }
  const alt = excerpt(note.image.alt) || 'untitled image';
  const caption = excerpt(note.caption);
  return caption ? `Photo: ${alt}, caption: ${caption}` : `Photo: ${alt}`;
}

/** Only embedded raster images from the contract are rendered (§4). */
const SAFE_IMAGE_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/;

export function isSafeImageUrl(url: string): boolean {
  return SAFE_IMAGE_URL.test(url);
}
