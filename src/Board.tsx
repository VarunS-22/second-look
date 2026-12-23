import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Config } from '@lichess-org/chessground/config';
import type { Key } from '@lichess-org/chessground/types';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { Position } from './game';
import { legalMoves } from './lesson';
import type { Color } from './lichess';

export interface Arrow {
  from: string;
  to: string;
  colour: 'red' | 'green' | 'blue';
}

/** A small note on a square, such as how many moves a piece has. */
export interface Label {
  square: string;
  text: string;
  colour: string;
}

export interface BoardProps {
  position: Position;
  orientation: Color;
  arrows?: Arrow[];
  labels?: Label[];
  /** Makes the pieces movable. If `position` hasn't changed afterwards, the move is taken back. */
  onMove?: (from: string, to: string) => void;
  /** Called when a square is tapped. */
  onSelect?: (square: string) => void;
}

const NO_ARROWS: Arrow[] = [];
const NO_LABELS: Label[] = [];

/**
 * Wraps Chessground, the board Lichess itself uses, as a React component.
 * It's created once and only updated after that, so pieces glide between positions.
 */
export function Board({ position, orientation, arrows = NO_ARROWS, labels = NO_LABELS, onMove, onSelect }: BoardProps) {
  const element = useRef<HTMLDivElement>(null);
  const board = useRef<Api>(null);
  const listeners = useRef({ onMove, onSelect });
  const sync = useRef(() => {});
  const movable = !!onMove;
  const active = movable || !!onSelect;
  listeners.current = { onMove, onSelect };

  useEffect(() => {
    const created = Chessground(element.current!, {
      // Start in the right place, or every piece would fly in from its starting square.
      fen: position.fen,
      orientation,
      animation: { duration: 250 },
      premovable: { enabled: false },
      drawable: { enabled: false },
      // Lets automated tests tap the board. Real builds accept real touches only.
      trustAllEvents: import.meta.env.DEV,
      movable: {
        free: false,
        events: {
          after: (from, to) => {
            // Let the lesson react first. If it accepts the move, the piece simply stays put.
            flushSync(() => listeners.current.onMove?.(from, to));
            sync.current();
          },
        },
      },
      events: { select: (square) => listeners.current.onSelect?.(square) },
    });
    board.current = created;
    sync.current();
    return () => {
      created.destroy();
      board.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const config: Config = {
      fen: position.fen,
      orientation,
      // A board you can only look at must let your finger scroll the page.
      viewOnly: !active,
      turnColor: position.turn,
      check: position.inCheck,
      lastMove: position.move ? [position.move.from as Key, position.move.to as Key] : undefined,
      movable: {
        color: movable ? position.turn : undefined,
        dests: movable ? (legalMoves(position.fen) as Map<Key, Key[]>) : new Map(),
      },
    };
    const shapes = [
      ...arrows.map(({ from, to, colour }) => ({ orig: from as Key, dest: to as Key, brush: colour })),
      ...labels.map(({ square, text, colour }) => ({ orig: square as Key, label: { text, fill: colour } })),
    ];
    sync.current = () => {
      // Order matters: turning the board rebuilds it, and a redraw queued before that
      // would draw the arrows on the old copy and never on the new one.
      board.current?.set(config);
      board.current?.cancelMove();
      board.current?.setAutoShapes(shapes);
    };
    sync.current();
  }, [position, orientation, movable, active, arrows, labels]);

  return <div ref={element} className="board" />;
}
