import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import { useEffect, useRef } from 'react';
import type { Position } from './game';
import type { Color } from './lichess';

/** Wraps Chessground, the board Lichess itself uses, as a React component. */
export function Board({ position, orientation }: { position: Position; orientation: Color }) {
  const element = useRef<HTMLDivElement>(null);
  const board = useRef<Api>(null);

  useEffect(() => {
    board.current = Chessground(element.current!, { viewOnly: true, animation: { duration: 180 } });
    return () => board.current?.destroy();
  }, []);

  useEffect(() => {
    board.current?.set({
      fen: position.fen,
      orientation,
      turnColor: position.turn,
      check: position.inCheck,
      lastMove: position.move ? [position.move.from as Key, position.move.to as Key] : undefined,
    });
  }, [position, orientation]);

  return <div ref={element} className="board" />;
}
