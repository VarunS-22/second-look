import { describe as group, expect, it } from 'vitest';
import type { Engine } from '../src/engine';
import type { LichessGame } from '../src/lichess';
import { forcingMoves, judge, legalMoves, lessonFor, pickFocus, play, playLine, sessionGames } from '../src/lesson';
import type { Session } from '../src/lesson';
import { describe } from '../src/moments';
import type { Moment, Option } from '../src/moments';

const option = (san: string, gain = 0, extra: Partial<Option> = {}): Option => ({
  san, from: 'a1', to: 'a2', gain, won: '', lost: '', line: [], ...extra,
});

// White: Rd1, Ke1. Black: Nd5 (free to take), Ke8.
const FREE_KNIGHT = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';

function moment(changes: Partial<Moment> = {}): Moment {
  const before = { fen: FREE_KNIGHT, turn: 'white' as const, inCheck: false, clock: {} };
  const after = play(FREE_KNIGHT, 'e1', 'e2')!;
  return {
    gameId: 'g', lost: false, ply: 1, moveNumber: 1, side: 'white', before, after,
    chanceBefore: 90, chanceAfter: 60, replyFound: false,
    better: describe(FREE_KNIGHT, { cp: 500, line: ['d1d5', 'e8e7', 'd5d1'] })!,
    ...changes,
  };
}

group('checks and captures', () => {
  it('finds captures and checks, but not quiet moves', () => {
    expect(forcingMoves(FREE_KNIGHT).map((m) => m.san)).toEqual(['Rxd5']);
    expect(forcingMoves('4k3/8/8/8/8/8/8/R3K3 w - - 0 1').map((m) => m.san)).toEqual(['Ra8+']);
  });

  it('counts a promotion once, as a queen', () => {
    expect(forcingMoves('3nk3/4P3/8/8/8/8/8/4K3 w - - 0 1').map((m) => m.san)).toEqual(['exd8=Q+']);
  });

  it('only includes moves for the side to move', () => {
    expect(forcingMoves(FREE_KNIGHT.replace(' w ', ' b '))).toEqual([]);
  });
});

group('playing on the board', () => {
  it('plays legal moves and refuses others', () => {
    expect(play(FREE_KNIGHT, 'd1', 'd5')).toMatchObject({ turn: 'black', move: { san: 'Rxd5', by: 'white' } });
    expect(play(FREE_KNIGHT, 'd1', 'h8')).toBeNull();
    expect(legalMoves(FREE_KNIGHT).get('d1')).toContain('d5');
  });

  it('plays out a line', () => {
    expect(playLine(FREE_KNIGHT, ['d1d5', 'e8e7']).map((p) => p.move!.san)).toEqual(['Rxd5', 'Ke7']);
  });
});

group('judging a move', () => {
  const never = () => Promise.reject(new Error('should not ask the engine'));
  const engine = (cp: number, line: string[]) => async () =>
    ({ evaluate: async () => ({ cp, line }) }) as unknown as Engine;

  it('knows the best move and your original move without asking', async () => {
    const m = moment({ reply: option('Nc3+', 3) });
    expect(await judge(m, play(FREE_KNIGHT, 'd1', 'd5')!, never)).toEqual({ good: true });
    expect(await judge(m, m.after, never)).toEqual({ good: false, reply: m.reply });
  });

  it('accepts a move that is nearly as good, and explains one that is not', async () => {
    const other = play(FREE_KNIGHT, 'd1', 'd4')!;
    expect(await judge(moment(), other, engine(600, ['e8e7']))).toMatchObject({ good: true });
    expect(await judge(moment(), other, engine(0, ['d5e3']))).toMatchObject({ good: false, reply: { san: 'Ne3' } });
  });

  it('knows checkmate is good without asking', async () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
    const m = moment({ before: { fen, turn: 'white', inCheck: false, clock: {} } });
    expect(await judge(m, play(fen, 'a1', 'a8')!, never)).toMatchObject({ good: true });
  });
});

group('choosing a lesson', () => {
  const quiet = option('Qd7');
  it('separates what you missed from what you allowed', () => {
    expect(lessonFor(moment())).toBe('chances');
    expect(lessonFor(moment({ better: quiet, reply: option('Nxe2', 3) }))).toBe('replies');
    expect(lessonFor(moment({ better: quiet, reply: option('Bc4') }))).toBe('plan');
    expect(lessonFor(moment({ reply: option('Qxf7#', 0, { mateIn: 1 }) }))).toBe('replies');
  });

  it('focuses on what cost the most in total', () => {
    const allowed = moment({ better: quiet, reply: option('Nxe2', 3), chanceBefore: 50, chanceAfter: 30 });
    expect(pickFocus([moment(), allowed])).toBe('chances');
    expect(pickFocus([moment(), allowed, allowed])).toBe('replies');
  });
});

group('which games to review', () => {
  const game = (id: string, createdAt: number) => ({ id, createdAt }) as LichessGame;
  const old = [game('b', 2), game('a', 1)];
  const session: Session = { gameIds: ['b', 'a'], lastGameAt: 2, answers: {} };
  const ids = (games: LichessGame[]) => games.map((g) => g.id);

  it('takes the two newest at first', () => {
    expect(ids(sessionGames([game('c', 3), ...old], null))).toEqual(['c', 'b']);
  });

  it('waits for two new games before starting another lesson', () => {
    expect(ids(sessionGames([game('c', 3), ...old], session))).toEqual(['b', 'a']);
    expect(ids(sessionGames([game('d', 4), game('c', 3), ...old], session))).toEqual(['d', 'c']);
  });
});
