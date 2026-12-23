import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { Position } from './game';
import type { Color } from './lichess';

/** The board as it stands after a chess.js move. */
export function toPosition(move: Move): Position {
  const by: Color = move.color === 'w' ? 'white' : 'black';
  return {
    fen: move.after,
    turn: by === 'white' ? 'black' : 'white',
    inCheck: new Chess(move.after).inCheck(),
    move: { san: move.san, from: move.from, to: move.to, by },
    clock: {},
  };
}
