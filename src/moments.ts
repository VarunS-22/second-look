/** Finds the moves that mattered most and works out what can be said about them for certain. */
import { Chess } from 'chess.js';
import type { Engine, Evaluation, Limit } from './engine';
import { replay, resultFor, sideOf } from './game';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';

/** First look at every position, then a longer look at suspicious moves only. */
const QUICK: Limit = { nodes: 20_000, ms: 1_000 };
const CAREFUL: Limit = { nodes: 200_000, ms: 3_000 };

/** Points of winning chance a move must cost to be a mistake, and a big one. */
const MISTAKE = 10;
const BIG_MISTAKE = 20;
export const MAX_MOMENTS = 4;

/**
 * Turns an engine score into a winning chance from 0 to 100, using Lichess's formula.
 * Losing a piece matters a lot in an even game, and hardly at all in a won one.
 */
export function winningChance(evaluation: Evaluation, side: Color): number {
  let white: number;
  if (evaluation.mate !== undefined) white = evaluation.mate > 0 ? 100 : 0;
  else {
    const cp = Math.max(-1000, Math.min(1000, evaluation.cp ?? 0));
    white = 100 / (1 + Math.exp(-0.00368208 * cp));
  }
  return side === 'white' ? white : 100 - white;
}

/** Finished positions need no engine. */
function finished(position: Position): Evaluation | null {
  const chess = new Chess(position.fen);
  if (chess.isCheckmate()) return { mate: position.turn === 'white' ? -1 : 1, line: [] };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0, line: [] };
  return null;
}

/** Evaluates every position in a game. Reports progress from 0 to 1. */
export async function evaluateGame(
  engine: Pick<Engine, 'evaluate'>,
  game: LichessGame,
  side: Color,
  onProgress: (fraction: number) => void = () => {},
): Promise<Evaluation[]> {
  const positions = replay(game);
  const results: Evaluation[] = [];
  for (const [i, position] of positions.entries()) {
    results.push(finished(position) ?? (await engine.evaluate(position.fen, QUICK)));
    onProgress(((i + 1) / positions.length) * 0.4);
  }

  const recheck = new Set<number>();
  positions.forEach((position, i) => {
    if (position.move?.by !== side) return;
    const drop = winningChance(results[i - 1], side) - winningChance(results[i], side);
    if (drop >= MISTAKE) recheck.add(i - 1).add(i);
  });
  let done = 0;
  for (const i of recheck) {
    results[i] = finished(positions[i]) ?? (await engine.evaluate(positions[i].fen, CAREFUL));
    onProgress(0.4 + (++done / recheck.size) * 0.6);
  }
  onProgress(1);
  return results;
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export interface Option {
  san: string;
  from: string;
  to: string;
  /** Pawns' worth of material won by the end of the exchange that follows. */
  gain: number;
  /** Pieces won and given up along the way: "n" for a knight, "np" for a knight and a pawn. */
  won: string;
  lost: string;
  /** Moves to checkmate, if this forces it. */
  mateIn?: number;
}

/**
 * Describes the first move of an engine line and what it wins.
 * Material is counted only once captures stop, so a fair trade isn't called a win.
 */
export function describe(fen: string, evaluation: Evaluation): Option | undefined {
  if (!evaluation.line.length) return undefined;
  const chess = new Chess(fen);
  const mover = chess.turn();
  const moves = evaluation.line.map((uci) =>
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }),
  );
  const [first] = moves;
  const option: Option = { san: first.san, from: first.from, to: first.to, gain: 0, won: '', lost: '' };
  const mate = evaluation.mate;
  if (mate !== undefined && mate !== 0 && mate > 0 === (mover === 'w')) option.mateIn = Math.abs(mate);

  const start = moves.findIndex((move) => move.captured || move.promotion);
  // A capture much later in the line is too far off to be the point of the move.
  if (start === -1 || start > 2) return option;
  let gain = 0;
  let won = '';
  let lost = '';
  let settled = false;
  for (const move of moves.slice(start)) {
    if (!move.captured && !move.promotion) {
      settled = true;
      break;
    }
    const swing = VALUE[move.captured ?? 'k'] + (move.promotion ? VALUE[move.promotion] - 1 : 0);
    gain += move.color === mover ? swing : -swing;
    // A promotion is marked "+" so it is never described as a simple capture.
    const pieces = (move.captured ?? '') + (move.promotion ? '+' : '');
    if (move.color === mover) won += pieces;
    else lost += pieces;
  }
  // If the line ran out mid-exchange we can't be sure, so claim nothing.
  return settled ? { ...option, gain, won, lost } : option;
}

export interface Moment {
  gameId: string;
  /** Whether you lost this game. */
  lost: boolean;
  /** Position number just after your move. */
  ply: number;
  moveNumber: number;
  side: Color;
  before: Position;
  after: Position;
  chanceBefore: number;
  chanceAfter: number;
  /** What you could have played. */
  better: Option;
  /** The strongest answer to what you did play. */
  reply?: Option;
  /** Whether your opponent played that answer. */
  replyFound: boolean;
}

/** Every move of yours that cost at least 10 points. */
export function findMoments(game: LichessGame, username: string, evaluations: Evaluation[]): Moment[] {
  const side = sideOf(game, username);
  const positions = replay(game);
  return positions.flatMap((after, ply) => {
    if (after.move?.by !== side) return [];
    const before = positions[ply - 1];
    const chanceBefore = winningChance(evaluations[ply - 1], side);
    const chanceAfter = winningChance(evaluations[ply], side);
    const better = describe(before.fen, evaluations[ply - 1]);
    if (chanceBefore - chanceAfter < MISTAKE || !better || better.san === after.move.san) return [];
    const reply = describe(after.fen, evaluations[ply]);
    return [{
      gameId: game.id,
      lost: resultFor(game, side) === 'loss',
      ply,
      moveNumber: Math.ceil(ply / 2),
      side,
      before,
      after,
      chanceBefore,
      chanceAfter,
      better,
      reply,
      replyFound: !!reply && positions[ply + 1]?.move?.san === reply.san,
    }];
  });
}

/**
 * The few moments worth your time, biggest first: your big mistakes, plus the
 * costliest mistake from each game you lost, so a loss always teaches something.
 */
export function pickMoments(moments: Moment[]): Moment[] {
  const cost = (m: Moment) => m.chanceBefore - m.chanceAfter;
  const sorted = [...moments].sort((a, b) => cost(b) - cost(a));
  const fromLosses = sorted.filter((m) => m.lost && sorted.find((other) => other.gameId === m.gameId) === m);
  const big = sorted.filter((m) => cost(m) >= BIG_MISTAKE && !fromLosses.includes(m));
  return [...fromLosses, ...big].slice(0, MAX_MOMENTS).sort((a, b) => cost(b) - cost(a));
}

const NAMES: Record<string, string> = { p: 'a pawn', n: 'a knight', b: 'a bishop', r: 'a rook', q: 'the queen' };

/** What a move achieves, in words, or nothing if we can't say for certain. */
export function outcome(option: Option): string {
  if (option.mateIn === 1) return 'is checkmate';
  if (option.mateIn) return `forces checkmate in ${option.mateIn}`;
  if (option.gain < 1) return '';
  if (NAMES[option.won] && !option.lost) return `wins ${NAMES[option.won]}`;
  if (NAMES[option.won] && NAMES[option.lost]) return `wins ${NAMES[option.won]} for ${NAMES[option.lost]}`;
  return option.gain === 1 ? 'wins a pawn' : `wins material worth ${option.gain} pawns`;
}
