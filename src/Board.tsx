import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import { useEffect, useRef } from 'react';
import type { Position } from './game';
import { legalMoves } from './lesson';
import type { Color } from './lichess';

export interface Arrow {
  from: string;
  to: string;
  colour: 'red' | 'green' | 'blue';
}

const NO_ARROWS: Arrow[] = [];

interface Props {
  position: Position;
  orientation: Color;
  arrows?: Arrow[];
  /**
   * Makes the board playable. The board always returns to `position` after a move,
   * so whoever is listening decides what happens next.
   */
  onMove?: (from: string, to: string) => void;
}

/** Wraps Chessground, the board Lichess itself uses, as a React component. */
export function Board({ position, orientation, arrows = NO_ARROWS, onMove }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const board = useRef<Api>(null);
  const listener = useRef(onMove);
  const reset = useRef(() => {});
  const playable = !!onMove;
  listener.current = onMove;

  useEffect(() => {
    board.current = Chessground(element.current!, {
      // A board you can only look at must let your finger scroll the page.
      viewOnly: !playable,
      orientation,
      // Lets automated tests tap the board. Real builds accept real touches only.
      trustAllEvents: import.meta.env.DEV,
      animation: { duration: 180 },
      draggable: { showGhost: true },
      premovable: { enabled: false },
      drawable: { enabled: false },
      movable: {
        free: false,
        events: {
          after: (from, to) => {
            reset.current();
            listener.current?.(from, to);
          },
        },
      },
    });
    return () => board.current?.destroy();
  }, [playable]);

  useEffect(() => {
    const config: Config = {
      fen: position.fen,
      orientation,
      turnColor: position.turn,
      check: position.inCheck,
      lastMove: position.move ? [position.move.from as Key, position.move.to as Key] : undefined,
      movable: {
        color: playable ? position.turn : undefined,
        dests: playable ? (legalMoves(position.fen) as Map<Key, Key[]>) : new Map(),
      },
    };
    reset.current = () => board.current?.set(config);
    // Order matters: turning the board rebuilds it, and a redraw queued before that
    // would draw the arrows on the old copy and never on the new one.
    reset.current();
    board.current?.cancelMove();
  }, [position, orientation, playable]);

  useEffect(() => {
    board.current?.setAutoShapes(
      arrows.map(({ from, to, colour }) => ({ orig: from as Key, dest: to as Key, brush: colour })),
    );
  }, [position, orientation, arrows, playable]);

  return <div ref={element} className="board" />;
}
