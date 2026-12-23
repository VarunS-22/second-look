/** Turns Lichess's raw game data into what the screen (and later the coach) needs. */
import { Chess } from 'chess.js';
import type { Color, LichessGame, LichessPlayer } from './lichess';

export interface Position {
  /** The whole board written as one line of text. */
  fen: string;
  turn: Color;
  inCheck: boolean;
  /** The move that led here. Missing for the starting position. */
  move?: { san: string; from: string; to: string; by: Color; secondsSpent?: number };
  /** Seconds each player has left, when Lichess recorded clocks. */
  clock: Partial<Record<Color, number>>;
}

export type Result = 'win' | 'loss' | 'draw';

export const other = (color: Color): Color => (color === 'white' ? 'black' : 'white');

export function sideOf(game: LichessGame, username: string): Color {
  return game.players.black.user?.id === username.toLowerCase() ? 'black' : 'white';
}

export function resultFor(game: LichessGame, side: Color): Result {
  if (!game.winner) return 'draw';
  return game.winner === side ? 'win' : 'loss';
}

export function playerName(player: LichessPlayer): string {
  if (player.aiLevel) return `Stockfish level ${player.aiLevel}`;
  return player.user?.name ?? 'Anonymous';
}

const ENDINGS: Record<string, string> = {
  mate: 'checkmate',
  resign: 'resignation',
  outoftime: 'time ran out',
  timeout: 'player left',
  stalemate: 'stalemate',
  draw: 'draw',
};

export const endingOf = (game: LichessGame): string => ENDINGS[game.status] ?? game.status;

/** Replays the game, returning the starting position and the one after every move. */
export function replay(game: LichessGame): Position[] {
  const chess = new Chess();
  const start = game.clock?.initial;
  const increment = game.clock?.increment ?? 0;
  const clock: Position['clock'] = start === undefined ? {} : { white: start, black: start };
  const positions: Position[] = [
    { fen: chess.fen(), turn: 'white', inCheck: false, clock: { ...clock } },
  ];

  game.moves.split(' ').filter(Boolean).forEach((san, i) => {
    const played = chess.move(san);
    const by: Color = i % 2 === 0 ? 'white' : 'black';
    const left = game.clocks?.[i];
    let secondsSpent: number | undefined;
    if (left !== undefined) {
      // Each player's first move is free on Lichess, so timing starts at their second.
      const before = game.clocks?.[i - 2];
      if (before !== undefined) secondsSpent = Math.max(0, (before - left) / 100 + increment);
      clock[by] = left / 100;
    }
    positions.push({
      fen: chess.fen(),
      turn: other(by),
      inCheck: chess.inCheck(),
      move: { san: played.san, from: played.from, to: played.to, by, secondsSpent },
      clock: { ...clock },
    });
  });
  return positions;
}

/** Adds newly fetched games to saved ones, newest first and without duplicates. */
export function mergeGames(saved: LichessGame[], fetched: LichessGame[]): LichessGame[] {
  const byId = new Map([...saved, ...fetched].map((game) => [game.id, game]));
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}
