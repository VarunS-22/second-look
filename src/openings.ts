/**
 * Compares your openings with known theory, and with what players at your level really play.
 * The data comes from scripts/openings. See docs/how-it-works.md.
 */
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { Evaluation } from './engine';
import { other, replay, sideOf } from './game';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';

export interface BookMove {
  /** The move as squares, such as "g1f3". */
  uci: string;
  /** How many of the sampled games went this way. */
  games: number;
  /** Stockfish's score after it, in hundredths of a pawn. Positive is good for White. */
  cp: number;
  /** How many named openings go through this move. None means it isn't theory. */
  lines: number;
}

export interface BookPosition {
  games: number;
  name?: string;
  moves: BookMove[];
}

/** The file as it is stored: short, because phones download it. */
export interface BookFile {
  names: string[];
  positions: Record<string, [games: number, name: number, moves: [string, number, number, number][]]>;
}

/** The board, whose turn it is and who may still castle. Different move orders can reach the same position. */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 3).join(' ');

export class Book {
  constructor(private file: BookFile) {}

  find(fen: string): BookPosition | undefined {
    const found = this.file.positions[positionKey(fen)];
    if (!found) return undefined;
    const [games, name, moves] = found;
    return {
      games,
      name: this.file.names[name],
      moves: moves.map(([uci, played, cp, lines]) => ({ uci, games: played, cp, lines })),
    };
  }
}

let loading: Promise<Book> | undefined;

/** Downloads the opening data the first time it's needed. */
export function loadBook(): Promise<Book> {
  loading ??= fetch(`${import.meta.env.BASE_URL}openings.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`The opening data returned an error (${response.status}).`);
      return response.json() as Promise<BookFile>;
    })
    .then((file) => new Book(file));
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

/** Hundredths of a pawn a move must give away to count as leaving the good path. */
const SLIP = 50;
/** Named gambits give something up on purpose, so they get more room. */
const GAMBIT = 100;
/** A recommended move must be about as good as the best one. */
const SOUND = 30;
/** The share of players that makes a move common enough to teach. */
const PLAYED = 0.05;

const forMover = (cp: number, side: Color) => (side === 'white' ? cp : -cp);

/** What a move gives away compared with the best known one, in hundredths of a pawn. */
export function costOf(position: BookPosition, cp: number, side: Color): number {
  const best = Math.max(...position.moves.map((move) => forMover(move.cp, side)));
  return Math.max(0, best - forMover(cp, side));
}

export const isSlip = (cost: number, lines = 0): boolean => cost >= (lines ? GAMBIT : SLIP);

/**
 * The move to learn here: sound, and the one most named openings go through. Without a
 * named one, it's a good move that people really play, not an oddity only a computer likes.
 */
export function theoryMove(position: BookPosition, side: Color): BookMove {
  const within = (cost: number) => position.moves.filter((move) => costOf(position, move.cp, side) <= cost);
  const named = within(SOUND).filter((move) => move.lines > 0);
  if (named.length) return named.reduce((best, move) => (move.lines > best.lines ? move : best));
  const played = within(SLIP - 1).filter((move) => move.games >= position.games * PLAYED);
  if (played.length) return played.reduce((best, move) => (move.games > best.games ? move : best));
  return position.moves.reduce((best, move) => (forMover(move.cp, side) > forMover(best.cp, side) ? move : best));
}

/** What players at your level usually answer, most common first. */
export function commonReplies(position: BookPosition, atLeast = 0.08, most = 3): (BookMove & { share: number })[] {
  return position.moves
    .map((move) => ({ ...move, share: move.games / position.games }))
    .filter(({ share }) => share >= atLeast)
    .sort((a, b) => b.games - a.games)
    .slice(0, most);
}

export interface Turn {
  ply: number;
  key: string;
  before: Position;
  after: Position;
  uci: string;
  book: BookPosition;
  /** The move played, if the book has it. */
  move?: BookMove;
  cost: number;
}

export interface OpeningReport {
  gameId: string;
  side: Color;
  name: string;
  /** Position number after the last move that was still a named opening. */
  knownUntil: number;
  /** Your first move that gave something away, and your opponent's. */
  slip?: Turn;
  theirSlip?: Turn;
  /** Your turns while the position was still in the book. */
  turns: Turn[];
}

/** Looks this far into a game: nine moves each. */
const OPENING = 18;

const moveOf = (before: Position, after: Position): Move => new Chess(before.fen).move(after.move!.san);

/** Follows a game through the book, noting where each player first went wrong. */
export function reviewOpening(book: Book, game: LichessGame, username: string, evaluations?: Evaluation[]): OpeningReport {
  const side = sideOf(game, username);
  const positions = replay(game).slice(0, OPENING + 1);
  const report: OpeningReport = {
    gameId: game.id,
    side,
    name: game.opening?.name ?? 'Unknown opening',
    knownUntil: 0,
    turns: [],
  };
  for (let ply = 1; ply < positions.length; ply++) {
    const [before, after] = [positions[ply - 1], positions[ply]];
    const found = book.find(before.fen);
    if (!found?.moves.length) break;
    const { lan } = moveOf(before, after);
    const move = found.moves.find(({ uci }) => uci === lan);
    // A rare move won't be in the book, but Stockfish has already looked at this game.
    const own = evaluations?.[ply];
    const cp = move?.cp ?? (own?.mate !== undefined ? Math.sign(own.mate) * 1000 : own?.cp);
    const cost = cp === undefined ? 0 : costOf(found, cp, before.turn);
    const turn: Turn = { ply, key: positionKey(before.fen), before, after, uci: lan, book: found, move, cost };
    if (move?.lines) report.knownUntil = ply;
    const mine = before.turn === side;
    if (mine) report.turns.push(turn);
    if (isSlip(cost, move?.lines)) {
      if (mine) report.slip ??= turn;
      else report.theirSlip ??= turn;
    }
    if (report.slip) break;
  }
  return report;
}

/** Every opening position you've had to move in, and what you did there. */
export function habitsOf(games: LichessGame[], username: string): Map<string, { gameId: string; san: string; at: number }[]> {
  const habits = new Map<string, { gameId: string; san: string; at: number }[]>();
  for (const game of games) {
    const side = sideOf(game, username);
    const positions = replay({ ...game, moves: game.moves.split(' ').slice(0, OPENING).join(' ') });
    for (const [i, after] of positions.entries()) {
      if (after.move?.by !== side) continue;
      const key = positionKey(positions[i - 1].fen);
      habits.set(key, [...(habits.get(key) ?? []), { gameId: game.id, san: after.move.san, at: game.createdAt }]);
    }
  }
  return habits;
}

/** A slip from an earlier game that you got right this time. */
export interface Fixed {
  before: Position;
  was: string;
  now: string;
}

/** Whether you met a position again and did better, which is the whole point of the loop. */
export function findFixed(report: OpeningReport, habits: ReturnType<typeof habitsOf>, playedAt: number): Fixed | undefined {
  for (const turn of report.turns) {
    if (turn === report.slip) continue;
    const earlier = (habits.get(turn.key) ?? []).filter(({ at }) => at < playedAt).sort((a, b) => b.at - a.at)[0];
    if (!earlier || earlier.san === turn.after.move!.san) continue;
    const { lan } = new Chess(turn.before.fen).move(earlier.san);
    const old = turn.book.moves.find(({ uci }) => uci === lan);
    if (old && isSlip(costOf(turn.book, old.cp, report.side), old.lines)) {
      return { before: turn.before, was: earlier.san, now: turn.after.move!.san };
    }
  }
  return undefined;
}

/** Where practice begins: just after your best move at the slip, or the last well-known position if you made none. */
export function practiceStart(book: Book, { slip, turns, side }: OpeningReport): Position | undefined {
  const after = (turn: Turn, uci: string): Position => {
    const move = new Chess(turn.before.fen).move(uci);
    return {
      fen: move.after,
      turn: other(side),
      inCheck: /[+#]/.test(move.san),
      move: { san: move.san, from: move.from, to: move.to, by: side },
      clock: {},
    };
  };
  const busy = (position: Position) => {
    const found = book.find(position.fen);
    return !!found && commonReplies(found).length > 0;
  };
  if (slip) {
    const start = after(slip, theoryMove(slip.book, side).uci);
    if (busy(start)) return start;
  }
  const choices = turns.filter((turn) => turn !== slip).map((turn) => after(turn, turn.uci));
  const wellKnown = choices.filter((position) => (book.find(position.fen)?.games ?? 0) >= 150 && busy(position));
  return wellKnown.at(-1) ?? choices.filter(busy).at(-1);
}
