/** Saves progress in this browser only. Nothing is sent anywhere. */
import type { Evaluation } from './engine';
import type { Session } from './lesson';
import type { Comparisons } from './highlights';
import type { LichessGame } from './lichess';

const KEY = 'second-look:v1';
const EVALUATIONS_KEY = 'second-look:evaluations:v2';
const UNFINISHED_KEY = 'second-look:unfinished:v1';
const COMPARISONS_KEY = 'second-look:comparisons:v1';
const SESSION_KEY = 'second-look:session:v1';

export interface Saved {
  username: string;
  games: LichessGame[];
}

export function load(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    return saved && typeof saved.username === 'string' && Array.isArray(saved.games) ? saved : null;
  } catch {
    return null;
  }
}

export function save(data: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage is full or blocked. The app still works, but won't remember these games.
  }
}

export function clear(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(EVALUATIONS_KEY);
    localStorage.removeItem(UNFINISHED_KEY);
    localStorage.removeItem(COMPARISONS_KEY);
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing was saved, so there is nothing to clear.
  }
}

/** Stockfish's results, by game, so no game is ever checked twice. */
export function loadEvaluations(): Record<string, Evaluation[]> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(EVALUATIONS_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as Record<string, Evaluation[]>) : {};
  } catch {
    return {};
  }
}

export function saveEvaluation(gameId: string, evaluations: Evaluation[]): void {
  try {
    localStorage.setItem(EVALUATIONS_KEY, JSON.stringify({ ...loadEvaluations(), [gameId]: evaluations }));
  } catch {
    // Not saved, so this game will be checked again next time.
  }
}

/** Your best moves compared with the next best, by game. */
export function loadComparisons(): Record<string, Comparisons> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COMPARISONS_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as Record<string, Comparisons>) : {};
  } catch {
    return {};
  }
}

export function saveComparisons(gameId: string, comparisons: Comparisons): void {
  try {
    localStorage.setItem(COMPARISONS_KEY, JSON.stringify({ ...loadComparisons(), [gameId]: comparisons }));
  } catch {
    // Not saved, so this game will be compared again next time.
  }
}

/** Results so far for the game being checked, so a reload carries on instead of starting over. */
export function loadUnfinished(gameId: string): Evaluation[] {
  try {
    const saved = JSON.parse(localStorage.getItem(UNFINISHED_KEY) ?? 'null') as
      | { gameId: string; evaluations: Evaluation[] }
      | null;
    return saved?.gameId === gameId && Array.isArray(saved.evaluations) ? saved.evaluations : [];
  } catch {
    return [];
  }
}

export function saveUnfinished(gameId: string, evaluations: Evaluation[]): void {
  try {
    localStorage.setItem(UNFINISHED_KEY, JSON.stringify({ gameId, evaluations }));
  } catch {
    // Not saved, so a reload will start this game again.
  }
}

/** Your current lesson: what you've answered and what to focus on. */
export function loadSession(): Session | null {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return saved && Array.isArray(saved.gameIds) && saved.answers ? saved : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Not saved, so the lesson will start again after a reload.
  }
}
