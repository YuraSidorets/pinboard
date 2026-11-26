import { memo } from 'react';
import { DEFAULT_STRING_SLACK, DEFAULT_STRING_WIDTH, getEffectiveNote, getPinWorld, stringPathData, useBoardStore } from '@/core';
import type { BoardState } from '@/core';
import { getDraftCurve } from './string-geometry';

const selectSourceNote = (s: BoardState) => {
  const id = s.ui.tool === 'connect' ? s.ui.connectFromId : null;
  if (!id) return undefined;
  return s.document.notes.find((n) => n.id === id);
};

/**
 * Connect-mode preview from the source fastener to the pointer. It subscribes
 * on its own so pointer movement does not re-render the committed strings.
 * Never interactive.
 */
export const ConnectDraft = memo(function ConnectDraft() {
  const source = useBoardStore(selectSourceNote);
  const pointer = useBoardStore((s) => s.ui.pointerWorld);
  const preview = useBoardStore((s) => s.ui.dragPreview);
  const color = useBoardStore((s) => s.document.appearance.defaultStringColor);

  if (!source || !pointer) return null;
  const curve = getDraftCurve(getPinWorld(getEffectiveNote(source, preview)), pointer, DEFAULT_STRING_SLACK);
  if (!curve) return null;
  const d = stringPathData(curve);

  return (
    <g className="pb-string-draft" data-testid="string-draft" aria-hidden="true">
      <path className="pb-string-draft__shadow" d={d} transform="translate(0.9 1.6)" strokeWidth={DEFAULT_STRING_WIDTH + 0.4} />
      <path className="pb-string-draft__core" d={d} stroke={color} strokeWidth={DEFAULT_STRING_WIDTH} />
      <circle className="pb-string-draft__end" cx={pointer.x} cy={pointer.y} r={2.5} fill={color} />
    </g>
  );
});
