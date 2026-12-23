/** The teaching rules: what to ask about a moment, how to judge answers, and what to focus on next. */
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { Engine } from './engine';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';
import { CAREFUL, describe, finished, outcome, winningChance } from './moments';
import type { Moment, Option } from './moments';

function toPosition(move: Move): Position {
  const chess = new Chess(move.after);
  const by: Color = move.color === 'w' ? 'white' : 'black';
  return {
    fen: move.after,
    turn: by === 'white' ? 'black' : 'white',
    inCheck: chess.inCheck(),
    move: { san: move.san, from: move.from, to: move.to, by },
    clock: {},
  };
}

/** Plays a move tapped on the board. Pawns reaching the end become queens. */
export function play(fen: string, from: string, to: string): Position | null {
  try {
    return toPosition(new Chess(fen).move({ from, to, promotion: 'q' }));
  } catch {
    return null; // not a legal move
  }
}

/** The positions along an engine line, so it can be played out on the board. */
export function playLine(fen: string, line: string[]): Position[] {
  const chess = new Chess(fen);
  return line.map((uci) =>
    toPosition(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })),
  );
}

export function legalMoves(fen: string): Map<string, string[]> {
  const moves = new Map<string, string[]>();
  for (const { from, to } of new Chess(fen).moves({ verbose: true })) {
    moves.set(from, [...(moves.get(from) ?? []), to]);
  }
  return moves;
}

export interface Forcing {
  san: string;
  from: string;
  to: string;
}

/** Every check and capture for the side to move. */
export function forcingMoves(fen: string): Forcing[] {
  return new Chess(fen)
    .moves({ verbose: true })
    .filter((move) => (move.captured || /[+#]/.test(move.san)) && (!move.promotion || move.promotion === 'q'))
    .map(({ san, from, to }) => ({ san, from, to }));
}

export const isForcing = (san: string): boolean => /[x+#]/.test(san);

/** The habits the coach teaches. */
export const LESSONS = {
  replies: {
    title: 'What can they do to me?',
    habit: 'Before you let go of a piece, look at every check and capture they would have.',
  },
  chances: {
    title: 'What can I take?',
    habit: 'Before you choose a move, look at every check and capture you have. Then pick.',
  },
  plan: {
    title: 'Which piece needs help?',
    habit: 'When there is nothing to win or save, improve the piece that is doing the least.',
  },
} as const;

export type Lesson = keyof typeof LESSONS;

export function lessonFor({ better, reply }: Moment): Lesson {
  const strength = (option?: Option) =>
    !option || !isForcing(option.san) || !outcome(option) ? 0 : option.mateIn ? 100 : option.gain;
  const missed = strength(better);
  const allowed = strength(reply);
  if (!missed && !allowed) return 'plan';
  return missed >= allowed ? 'chances' : 'replies';
}

/** The one habit that cost you the most across these moments. */
export function pickFocus(moments: Moment[]): Lesson {
  const cost: Record<Lesson, number> = { replies: 0, chances: 0, plan: 0 };
  for (const moment of moments) cost[lessonFor(moment)] += moment.chanceBefore - moment.chanceAfter;
  return (Object.keys(cost) as Lesson[]).reduce((best, lesson) => (cost[lesson] > cost[best] ? lesson : best));
}

export interface Verdict {
  good: boolean;
  /** The strongest answer to the move you chose, if there is one. */
  reply?: Option;
}

/** A move this close to the best one is as good for learning purposes. */
const CLOSE_ENOUGH = 7;

/** Judges the move you chose, asking Stockfish only when the answer isn't already known. */
export async function judge(moment: Moment, choice: Position, engine: () => Promise<Engine>): Promise<Verdict> {
  const san = choice.move!.san;
  if (san === moment.better.san) return { good: true };
  if (san === moment.after.move!.san) return { good: false, reply: moment.reply };
  const evaluation = finished(choice) ?? (await (await engine()).evaluate(choice.fen, CAREFUL));
  const drop = moment.chanceBefore - winningChance(evaluation, moment.side);
  return { good: drop <= CLOSE_ENOUGH, reply: describe(choice.fen, evaluation) };
}

export type Step = 'scan' | 'choose' | 'reply' | 'review';

/** How far you got with one moment. Saved, so a phone call doesn't lose your place. */
export interface Answer {
  step: Step;
  /** The checks and captures you found, and how many there were. */
  found: string[];
  total: number;
  /** Whether you found a strong move by yourself. */
  solved?: boolean;
}

export interface Session {
  gameIds: string[];
  /** When the newest of these games was played. */
  lastGameAt: number;
  answers: Record<string, Answer>;
  /** Set once you finish. */
  focus?: Lesson;
}

/** How many games the coach looks at in one session. */
export const SESSION_GAMES = 2;

export const momentKey = (moment: Moment): string => `${moment.gameId}-${moment.ply}`;

export const gamesSince = (games: LichessGame[], session: Session): LichessGame[] =>
  games.filter((game) => game.createdAt > session.lastGameAt);

/** Stays with the current session until you have played enough new games for another. */
export function sessionGames(games: LichessGame[], session: Session | null): LichessGame[] {
  if (session && gamesSince(games, session).length < SESSION_GAMES) {
    const current = games.filter((game) => session.gameIds.includes(game.id));
    if (current.length) return current;
  }
  return games.slice(0, SESSION_GAMES);
}
