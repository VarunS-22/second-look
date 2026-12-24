/** The teaching rules: what to ask about a moment, how to judge answers, and what to focus on next. */
import { Chess } from 'chess.js';
import type { Engine } from './engine';
import { explain } from './explain';
import type { Why } from './explain';
import type { Position } from './game';
import type { LichessGame } from './lichess';
import { CAREFUL, describe, finished, outcome, winningChance } from './moments';
import type { Moment, Option } from './moments';
import { toPosition } from './positions';

/** Plays a move tapped on the board. Pawns reaching the end become queens. */
export function play(fen: string, from: string, to: string): Position | null {
  try {
    return toPosition(new Chess(fen).move({ from, to, promotion: 'q' }));
  } catch {
    return null; // not a legal move
  }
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

const explained = new WeakMap<Moment, Why>();

/** Why the better move was better. Worked out once per moment, since it takes a while on a phone. */
export function explainMoment(moment: Moment): Why {
  let why = explained.get(moment);
  if (!why) {
    const { before, after, side, better, reply } = moment;
    why = explain(before.fen, side, better.line, after.move!, reply?.line ?? []);
    explained.set(moment, why);
  }
  return why;
}

export function lessonFor(moment: Moment): Lesson {
  const { better, reply } = moment;
  const strength = (option?: Option) =>
    !option || !isForcing(option.san) || !outcome(option) ? 0 : option.mateIn ? 100 : option.gain;
  const missed = strength(better);
  const allowed = strength(reply);
  if (!missed && !allowed) {
    // The loss may only show after a few exchanges, so look at how both lines end.
    const why = explainMoment(moment);
    if (why.chosenStory.net < 0 || why.problems.length) return 'replies';
    return why.betterStory.net > 0 ? 'chances' : 'plan';
  }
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
export const CLOSE_ENOUGH = 7;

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
  /** The good moves you've looked at, and whether you saw the idea straight away. */
  ideas?: Record<string, boolean>;
  /** Openings you've practised, by game, with your score. */
  openings?: Record<string, string>;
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
