import { describe as group, expect, it } from 'vitest';
import { Engine, EngineError, parseInfo } from '../src/engine';
import type { EnginePort, Evaluation } from '../src/engine';
import type { LichessGame } from '../src/lichess';
import type { Moment } from '../src/moments';
import { describe, evaluateGame, findMoments, outcome, pickMoments, winningChance } from '../src/moments';

const LIMIT = { nodes: 1, ms: 1 };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** A pretend Stockfish that gives scripted replies. */
function fakeEngine(reply: (message: string) => string[]): EnginePort & { sent: string[] } {
  const port: EnginePort & { sent: string[] } = {
    sent: [],
    onmessage: null,
    onerror: null,
    terminate() {},
    postMessage(message: string) {
      port.sent.push(message);
      const lines = message === 'uci' ? ['uciok'] : message === 'isready' ? ['readyok'] : reply(message);
      for (const data of lines) {
        queueMicrotask(() => port.onmessage?.call(port as unknown as Worker, { data } as MessageEvent));
      }
    },
  };
  return port;
}

group('talking to Stockfish', () => {
  it('reads scores from White’s side whoever is to move', () => {
    const message = 'info depth 12 score cp 35 nodes 900 pv e7e5 g1f3';
    expect(parseInfo(message, true)).toEqual({ cp: 35, line: ['e7e5', 'g1f3'] });
    expect(parseInfo(message, false)).toEqual({ cp: -35, line: ['e7e5', 'g1f3'] });
    expect(parseInfo('info depth 5 score mate -2 pv a1a2', false)).toEqual({ mate: 2, line: ['a1a2'] });
  });

  it('ignores unfinished guesses and other chatter', () => {
    expect(parseInfo('info depth 13 score cp 28 lowerbound nodes 60 pv g1f3', true)).toBeNull();
    expect(parseInfo('info depth 13 currmove g1f3', true)).toBeNull();
    expect(parseInfo('bestmove g1f3', true)).toBeNull();
  });

  it('sends a position and returns the last full answer', async () => {
    const port = fakeEngine((message) =>
      message.startsWith('go')
        ? ['info score cp 10 pv a2a3', 'info score cp 40 pv e2e4 e7e5', 'info score cp 90 lowerbound pv d2d4', 'bestmove e2e4']
        : [],
    );
    const engine = await Engine.start(port);
    expect(await engine.evaluate(START, { nodes: 500, ms: 100 })).toEqual({ cp: 40, line: ['e2e4', 'e7e5'] });
    expect(port.sent.slice(-2)).toEqual([`position fen ${START}`, 'go nodes 500 movetime 100']);
  });

  it('asks for several moves at once, one question at a time, then goes back to one', async () => {
    let asking = 0;
    const port = fakeEngine((message) => {
      if (!message.startsWith('go')) return [];
      asking++;
      return ['info multipv 1 score cp 40 pv e2e4', 'info multipv 2 score cp 30 pv d2d4', 'info multipv 2 score cp 35 pv g1f3', 'info multipv 3 score cp 20 pv e2e4', `bestmove ${asking}`];
    });
    const engine = await Engine.start(port);
    const [several, one] = await Promise.all([engine.evaluateOptions(START, LIMIT, 3), engine.evaluate(START, LIMIT)]);
    expect(several.map(({ line }) => line[0])).toEqual(['e2e4', 'g1f3']); // no move twice
    expect(one.line[0]).toBe('e2e4');
    expect(port.sent.slice(2)).toEqual([
      'isready',
      'setoption name MultiPV value 3', `position fen ${START}`, 'go nodes 1 movetime 1',
      'setoption name MultiPV value 1', `position fen ${START}`, 'go nodes 1 movetime 1',
    ]);
  });

  it('reports a crash instead of waiting forever', async () => {
    const engine = await Engine.start(fakeEngine(() => []));
    const waiting = engine.evaluate(START, LIMIT);
    engine.stop();
    await expect(waiting).rejects.toThrow(EngineError);
  });
});

group('winning chances', () => {
  it('is even at zero and mirrored between sides', () => {
    expect(winningChance({ cp: 0, line: [] }, 'white')).toBe(50);
    expect(winningChance({ cp: 300, line: [] }, 'white')).toBeCloseTo(75.1, 1);
    expect(winningChance({ cp: 300, line: [] }, 'black')).toBeCloseTo(24.9, 1);
    expect(winningChance({ mate: -3, line: [] }, 'black')).toBe(100);
  });
});

group('describing what a move wins', () => {
  it('sees a free knight', () => {
    const option = describe('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', { cp: 500, line: ['d1d5', 'e8e7', 'd5d1'] })!;
    expect(option).toMatchObject({ san: 'Rxd5', gain: 3, won: 'n', lost: '' });
    expect(outcome(option)).toBe('wins a knight');
  });

  it('says what was given up for it', () => {
    const fen = '4k3/8/8/3n4/8/8/1r3P2/3RK3 w - - 0 1';
    const option = describe(fen, { cp: 300, line: ['d1d5', 'b2f2', 'e1d1', 'f2f8'] })!;
    expect(option.gain).toBe(2);
    expect(outcome(option)).toBe('wins a knight for a pawn');
  });

  it('does not call a fair trade a win', () => {
    const option = describe('4k3/2p5/3n4/8/8/8/8/3RK3 w - - 0 1', { cp: 0, line: ['d1d6', 'c7d6', 'e1e2'] })!;
    expect(option.gain).toBe(-2);
    expect(outcome(option)).toBe('');
  });

  it('claims nothing if the line stops mid-exchange', () => {
    expect(describe('4k3/2p5/3n4/8/8/8/8/3RK3 w - - 0 1', { cp: 0, line: ['d1d6'] })!.gain).toBe(0);
  });

  it('counts a fork that wins a rook next move', () => {
    const option = describe('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', { cp: 600, line: ['d5c7', 'e8d7', 'c7a8', 'd7d6'] })!;
    expect(outcome(option)).toBe('wins a rook');
  });

  it('only credits checkmate to the side giving it', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1';
    expect(outcome(describe(fen, { mate: 1, line: ['a1a8'] })!)).toBe('is checkmate');
    expect(outcome(describe(fen, { mate: -4, line: ['a1a2'] })!)).toBe('');
  });
});

group('finding key moments', () => {
  // Black walks into Scholar's mate: 3...Nf6 allows Qxf7#.
  const game: LichessGame = {
    id: 'example1', rated: true, speed: 'rapid', createdAt: 1, status: 'mate', winner: 'white',
    players: { white: { user: { id: 'rival', name: 'Rival' } }, black: { user: { id: 'learner', name: 'Learner' } } },
    moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
  };
  const flat = (): Evaluation[] => Array.from({ length: 8 }, () => ({ cp: 0, line: [], careful: true }));

  it('finds the mistake and whether the opponent used it', () => {
    const evaluations = flat();
    evaluations[5] = { cp: 20, line: ['g7g6', 'h5f3'], careful: true };
    evaluations[6] = { mate: 1, line: ['h5f7'], careful: true };
    evaluations[7] = { mate: 1, line: [] };
    const [moment, ...rest] = findMoments(game, 'Learner', evaluations);
    expect(rest).toEqual([]);
    expect(moment).toMatchObject({ ply: 6, moveNumber: 3, side: 'black', replyFound: true });
    expect(moment.better.san).toBe('g6');
    expect(outcome(moment.reply!)).toBe('is checkmate');
  });

  it("never blames you for your opponent's mistakes", () => {
    const evaluations = flat();
    for (const i of [5, 6, 7]) evaluations[i] = { cp: -900, line: ['g7g6'], careful: true };
    expect(findMoments(game, 'Learner', evaluations)).toEqual([]);
  });

  it('keeps the four biggest, biggest first', () => {
    const base = findMoments(game, 'Learner', [
      ...flat().slice(0, 5), { cp: 0, line: ['g7g6'], careful: true }, { mate: 1, line: ['h5f7'], careful: true }, { mate: 1, line: [] },
    ])[0];
    const moments = [30, 45, 10, 25, 5].map((chanceAfter) => ({ ...base, lost: false, chanceBefore: 50, chanceAfter }));
    expect(pickMoments(moments).map((m) => m.chanceAfter)).toEqual([5, 10, 25, 30]);
  });

  it('always includes the costliest mistake from a loss, but not small ones from a win', () => {
    const make = (gameId: string, lost: boolean, chanceAfter: number) =>
      ({ gameId, lost, chanceBefore: 50, chanceAfter, better: { gain: 3, won: 'n' } }) as Moment;
    const wins = [5, 10, 15, 20, 35].map((after) => make('won', false, after));
    const losses = [make('lost', true, 38), make('lost', true, 33)];
    expect(pickMoments([...wins, ...losses]).map((m) => m.chanceAfter)).toEqual([5, 10, 15, 33]);
    expect(pickMoments([make('won', false, 38)])).toEqual([]);
  });

  it('puts mistakes you can see on the board before subtle ones', () => {
    const before = { fen: START, turn: 'white', inCheck: false, clock: {} };
    const after = { move: { from: 'e2', to: 'e4', san: 'e4' } };
    const make = (chanceAfter: number, gain: number) =>
      ({ gameId: 'g', lost: false, chanceBefore: 90, chanceAfter, before, after, better: { gain, won: 'n' } }) as Moment;
    const picked = pickMoments([make(10, 0), make(20, 0), make(40, 3), make(50, 3), make(60, 3)]);
    expect(picked.map((m) => m.chanceAfter)).toEqual([10, 40, 50, 60]);
  });

  it('looks twice only at suspicious moves, and never at checkmate', async () => {
    const asked: string[] = [];
    let progress = 0;
    const engine = {
      async evaluate(fen: string, limit: { nodes: number }) {
        asked.push(`${fen.split(' ')[5]}${fen.split(' ')[1]}:${limit.nodes}`);
        return fen.includes('w') && fen.endsWith(' 4') ? { mate: 1, line: ['h5f7'] } : { cp: 0, line: ['g7g6'] };
      },
    };
    const results = await evaluateGame(engine, game, 'black', { onProgress: (fraction) => (progress = fraction) });
    expect(results).toHaveLength(8);
    expect(results[7]).toEqual({ mate: 1, line: [], careful: true });
    expect(asked.filter((entry) => entry.endsWith(':30000'))).toEqual(['3b:30000', '4w:30000']);
    expect(asked).toHaveLength(9);
    expect(progress).toBe(1);
  });

  it('carries on from saved results instead of starting over', async () => {
    const saved: Evaluation[][] = [];
    let calls = 0;
    const engine = {
      async evaluate() {
        calls++;
        return { cp: 0, line: ['g7g6'] };
      },
    };
    const known = flat().slice(0, 5);
    const results = await evaluateGame(engine, game, 'white', { known, onQuick: (r) => saved.push([...r]) });
    expect(calls).toBe(2); // positions 5 and 6; position 7 is checkmate
    expect(saved.map((r) => r.length)).toEqual([6, 7, 8]);
    expect(results).toHaveLength(8);
    expect(known).toHaveLength(5);
  });

  it('says nothing about moves that only had a quick look', () => {
    const evaluations = flat();
    evaluations[6] = { mate: 1, line: ['h5f7'] };
    expect(findMoments(game, 'Learner', evaluations)).toEqual([]);
  });
});
