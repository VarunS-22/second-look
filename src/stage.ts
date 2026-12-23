import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import type { BoardProps } from './Board';

export type Scene = Omit<BoardProps, 'orientation'>;

/** Lets each step of a lesson direct the one shared board, so it never blinks between steps. */
export const StageContext = createContext<(scene: Scene) => void>(() => {});

/** Shows a position. Arrows and labels should be memoised, since a new array counts as a change. */
export function useStage({ position, arrows, labels, onMove, onSelect }: Scene): void {
  const show = useContext(StageContext);
  const latest = useRef({ onMove, onSelect });
  latest.current = { onMove, onSelect };
  const movable = !!onMove;
  const selectable = !!onSelect;
  useLayoutEffect(() => {
    show({
      position,
      arrows,
      labels,
      onMove: movable ? (from, to) => latest.current.onMove?.(from, to) : undefined,
      onSelect: selectable ? (square) => latest.current.onSelect?.(square) : undefined,
    });
  }, [position, arrows, labels, movable, selectable, show]);
}
