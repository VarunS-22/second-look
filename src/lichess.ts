/** Everything that talks to Lichess lives here. See docs/how-it-works.md. */

export type Color = 'white' | 'black';

export interface LichessPlayer {
  user?: { id: string; name: string };
  rating?: number;
  ratingDiff?: number;
  aiLevel?: number;
}

/** The parts of Lichess's game JSON that we use. */
export interface LichessGame {
  id: string;
  rated: boolean;
  speed: string;
  createdAt: number;
  status: string;
  winner?: Color;
  players: Record<Color, LichessPlayer>;
  opening?: { eco: string; name: string; ply: number };
  /** Moves in standard notation, separated by spaces: "e4 e5 Nf3". */
  moves: string;
  /** Time left after each move, in hundredths of a second. */
  clocks?: number[];
  clock?: { initial: number; increment: number };
}

export class LichessError extends Error {}

/** Standard chess only: variants such as Chess960 need different lessons. */
const SPEEDS = 'ultraBullet,bullet,blitz,rapid,classical,correspondence';

export function gamesUrl(username: string, max: number, until?: number): string {
  const params = new URLSearchParams({
    max: String(max),
    perfType: SPEEDS,
    opening: 'true',
    clocks: 'true',
  });
  if (until !== undefined) params.set('until', String(until));
  return `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`;
}

/**
 * Reads "newline-delimited JSON": one complete JSON object per line.
 * Network chunks can end anywhere, even mid-word, so the unfinished last line
 * is held back until the rest of it arrives.
 */
export async function* readNdjson<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop()!;
      for (const line of lines) if (line.trim()) yield JSON.parse(line) as T;
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

export interface FetchOptions {
  max: number;
  /** Only games created at or before this time (milliseconds). */
  until?: number;
  signal?: AbortSignal;
}

/** Fetches finished games, newest first. */
export async function fetchGames(username: string, options: FetchOptions): Promise<LichessGame[]> {
  let response: Response;
  try {
    // Browsers identify this site to Lichess themselves. Setting our own
    // User-Agent here could make some browsers block the request.
    response = await fetch(gamesUrl(username, options.max, options.until), {
      headers: { Accept: 'application/x-ndjson' },
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new LichessError("Couldn't reach Lichess. Check your connection and try again.");
  }

  if (response.status === 404) {
    throw new LichessError(`Lichess couldn't find a player called "${username}". Check the spelling.`);
  }
  if (response.status === 429) {
    throw new LichessError('Lichess is asking us to slow down. Wait a minute, then try again.');
  }
  if (!response.ok || !response.body) {
    throw new LichessError(`Lichess returned an error (${response.status}). Try again shortly.`);
  }

  const games: LichessGame[] = [];
  for await (const game of readNdjson<LichessGame>(response.body)) games.push(game);
  return games;
}
