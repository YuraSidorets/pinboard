import { memo } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { stringPathData } from '@/core';
import type { Connection, ConnectionId, Note } from '@/core';
import { getConnectionCurve, getHitWidth } from './string-geometry';

export interface ConnectionStringProps {
  connection: Connection;
  /** Effective (drag-preview applied) endpoint notes. */
  from: Note | undefined;
  to: Note | undefined;
  zoom: number;
  selected: boolean;
  /** True only in select mode: the hit path takes pointer input. */
  interactive: boolean;
  onSelect: (id: ConnectionId) => void;
}

/** Shadow offset in world px; light comes from the top left. */
const SHADOW_DX = 0.9;
const SHADOW_DY = 1.6;

/**
 * One yarn connection: shadow, selection halo, colored core, narrow highlight
 * and a transparent hit stroke. Memoized: it re-renders only when its own
 * notes, connection record, zoom, selection or tool state change.
 */
export const ConnectionString = memo(function ConnectionString(props: ConnectionStringProps) {
  const { connection, from, to, zoom, selected, interactive, onSelect } = props;
  const curve = getConnectionCurve(from, to, connection.slack);
  if (!curve) return null;

  const d = stringPathData(curve);
  const width = connection.width;
  const hitWidth = getHitWidth(width, zoom);
  const haloWidth = width + 5 / zoom;

  const handlePointerDown = (event: ReactPointerEvent<SVGPathElement>) => {
    if (!interactive || event.button !== 0 || event.defaultPrevented) return;
    onSelect(connection.id);
  };

  return (
    <g
      className="pb-string"
      data-connection-id={connection.id}
      data-selected={selected ? 'true' : undefined}
    >
      <path
        className="pb-string__shadow"
        d={d}
        transform={`translate(${SHADOW_DX} ${SHADOW_DY})`}
        strokeWidth={width + 0.4}
      />
      <path className="pb-string__halo" d={d} strokeWidth={haloWidth} />
      <path className="pb-string__core" d={d} stroke={connection.color} strokeWidth={width} />
      <path
        className="pb-string__highlight"
        d={d}
        transform="translate(-0.2 -0.3)"
        strokeWidth={Math.max(0.2, width * 0.3)}
      />
      <path
        className="pb-string__hit"
        d={d}
        strokeWidth={hitWidth}
        data-board-interactive={interactive ? '' : undefined}
        data-testid={`string-hit-${connection.id}`}
        aria-label="String connection"
        style={{ pointerEvents: interactive ? 'stroke' : 'none' }}
        onPointerDown={handlePointerDown}
      />
    </g>
  );
});
