import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatClock, mergeGames, replay, resultFor, sideOf } from '../src/game';
import { LichessError, fetchGames, gamesUrl, readNdjson } from '../src/lichess';
import type { LichessGame } from '../src/lichess';

/** An invented game in Lichess's format: Scholar's mate, with 2 seconds added per move. */
const game: LichessGame = {
  id: 'example1',
  rated: true,
  speed: 'rapid',
  createdAt: 2000,
  status: 'mate',
  winner: 'white',
  players: {
    white: { user: { id: 'learner', name: 'Learner' }, rating: 1100 },
    black: { user: { id: 'rival', name: 'Rival' }, rating: 1120 },
  },
  moves: 'e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#',
  clocks: [60000, 60000, 59700, 59000, 59900, 58000, 59000],
  clock: { initial: 600, increment: 2 },
};

/** Sends bytes in small pieces, as a slow network might. */
function streamOf(text: string, size: number): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const items: unknown[] = [];
  for await (const item of readNdjson(stream)) items.push(item);
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe('reading games from Lichess', () => {
  it('handles lines and accented letters split across chunks', async () => {
    const expected = [{ name: 'José' }, { name: 'Zoë' }];
    const text = expected.map((item) => JSON.stringify(item)).join('\n');
    for (const size of [1, 3, 7, 1000]) {
      expect(await collect(streamOf(text, size))).toEqual(expected);
      expect(await collect(streamOf(`${text}\n`, size))).toEqual(expected);
    }
  });

  it('returns nothing for an empty response', async () => {
    expect(await collect(streamOf('', 1))).toEqual([]);
  });

  it('makes usernames safe to put in the address', () => {
    expect(gamesUrl('a/b?c', 5)).toContain('/api/games/user/a%2Fb%3Fc?max=5');
  });

  it.each([[404, /find a player/], [429, /slow down/], [500, /500/]])(
    'explains a %i response',
    async (status, message) => {
      vi.stubGlobal('fetch', async () => new Response('{}', { status }));
      const attempt = fetchGames('nobody', { max: 1 });
      await expect(attempt).rejects.toThrow(LichessError);
      await expect(attempt).rejects.toThrow(message);
    },
  );
});

describe('understanding a game', () => {
  it('replays every move', () => {
    const positions = replay(game);
    expect(positions).toHaveLength(8);
    expect(positions[7]).toMatchObject({
      inCheck: true,
      turn: 'black',
      move: { san: 'Qxf7#', from: 'h5', to: 'f7', by: 'white' },
    });
  });

  it('works out time spent, including the added seconds', () => {
    const positions = replay(game);
    expect(positions[1].move?.secondsSpent).toBeUndefined();
    expect(positions[3].move?.secondsSpent).toBe(5); // 600 -> 597, plus 2 added back
    expect(positions[3].clock).toEqual({ white: 597, black: 600 });
  });

  it('still works without clocks', () => {
    const positions = replay({ ...game, clocks: undefined, clock: undefined });
    expect(positions[7].clock).toEqual({});
  });

  it('knows which side you played, whatever the capitals', () => {
    expect(sideOf(game, 'LEARNER')).toBe('white');
    expect(sideOf(game, 'Rival')).toBe('black');
    expect(resultFor(game, 'black')).toBe('loss');
    expect(resultFor({ ...game, winner: undefined }, 'black')).toBe('draw');
  });

  it('merges without duplicates, newest first', () => {
    const newer = { ...game, id: 'example2', createdAt: 3000 };
    expect(mergeGames([game], [newer, game]).map((g) => g.id)).toEqual(['example2', 'example1']);
  });

  it('formats clocks', () => {
    expect(formatClock(605.9)).toBe('10:05');
    expect(formatClock(9)).toBe('0:09');
  });
});
