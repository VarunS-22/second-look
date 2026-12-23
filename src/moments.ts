/** Finds the moves that mattered most and works out what can be said about them for certain. */
import { Chess } from 'chess.js';
import type { Engine, Evaluation, Limit } from './engine';
import { problemsWith } from './explain';
import { replay, resultFor, sideOf } from './game';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';

/**
 * A quick look at every position, then a longer look at the most suspicious moves.
 * The time caps keep two games under about a minute even on a slow phone.
 */
const QUICK: Limit = { nodes: 8_000, ms: 300 };
export const CAREFUL: Limit = { nodes: 30_000, ms: 1_000 };
/** Quick looks are rough, so moves slightly below the mistake line get a second look too. */
const SUSPICIOUS = 8;
const MAX_SECOND_LOOKS = 5;

/**
 * Points of winning chance a move must cost to be a mistake, and a big one.
 * Results vary by a few points between runs. At 20, two moves in a test game kept
 * dropping in and out; at 15 there is room for that.
 */
const MISTAKE = 10;
const BIG_MISTAKE = 15;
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
export function finished(position: Position): Evaluation | null {
  const chess = new Chess(position.fen);
  if (chess.isCheckmate()) return { mate: position.turn === 'white' ? -1 : 1, line: [], careful: true };
  if (chess.isStalemate() || chess.isInsufficientMaterial()) return { cp: 0, line: [], careful: true };
  return null;
}

export interface EvaluateOptions {
  /** Quick results from an earlier visit, so an interrupted check can carry on. */
  known?: Evaluation[];
  /** Called with all quick results so far, so they can be saved. */
  onQuick?: (results: Evaluation[]) => void;
  /** Called with a number from 0 to 1. */
  onProgress?: (fraction: number) => void;
}

/** Evaluates every position in a game. */
export async function evaluateGame(
  engine: Pick<Engine, 'evaluate'>,
  game: LichessGame,
  side: Color,
  { known = [], onQuick, onProgress }: EvaluateOptions = {},
): Promise<Evaluation[]> {
  const positions = replay(game);
  const results = known.slice(0, positions.length);
  for (let i = results.length; i < positions.length; i++) {
    results.push(finished(positions[i]) ?? (await engine.evaluate(positions[i].fen, QUICK)));
    onQuick?.(results);
    onProgress?.(((i + 1) / positions.length) * 0.6);
  }

  const suspects = positions
    .map((position, i) => ({
      i,
      drop:
        position.move?.by === side ? winningChance(results[i - 1], side) - winningChance(results[i], side) : 0,
    }))
    .filter(({ drop }) => drop >= SUSPICIOUS)
    .sort((a, b) => b.drop - a.drop)
    .slice(0, MAX_SECOND_LOOKS);
  const recheck = new Set(suspects.flatMap(({ i }) => [i - 1, i]));
  let done = 0;
  for (const i of recheck) {
    results[i] = finished(positions[i]) ?? {
      ...(await engine.evaluate(positions[i].fen, CAREFUL)),
      careful: true,
    };
    onProgress?.(0.6 + (++done / recheck.size) * 0.4);
  }
  onProgress?.(1);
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
  /** The best play that follows, starting with this move, as squares. */
  line: string[];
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
  const option: Option = { san: first.san, from: first.from, to: first.to, gain: 0, won: '', lost: '', line: evaluation.line };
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

/** Every move of yours that cost at least 10 points, going by careful looks only. */
export function findMoments(game: LichessGame, username: string, evaluations: Evaluation[]): Moment[] {
  const side = sideOf(game, username);
  const positions = replay(game);
  return positions.flatMap((after, ply) => {
    if (after.move?.by !== side) return [];
    if (!evaluations[ply - 1].careful || !evaluations[ply].careful) return [];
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

/** Whether you could see what went wrong on the board, rather than having to trust the computer. */
function isConcrete({ before, after, better, reply }: Moment): boolean {
  if (outcome(better) || (reply && outcome(reply))) return true;
  const { from, to } = after.move!;
  return problemsWith(before.fen, new Chess(before.fen).move({ from, to, promotion: 'q' })).length > 0;
}

/**
 * The few moments worth your time, biggest first: your big mistakes, plus the
 * costliest mistake from each game you lost, so a loss always teaches something.
 * Mistakes with a visible reason come before subtle ones, which teach very little.
 */
export function pickMoments(moments: Moment[]): Moment[] {
  const cost = (m: Moment) => m.chanceBefore - m.chanceAfter;
  const byCost = [...moments].sort((a, b) => cost(b) - cost(a));
  const concrete = new Set(byCost.filter(isConcrete));
  const sorted = [...byCost.filter((m) => concrete.has(m)), ...byCost.filter((m) => !concrete.has(m))];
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
