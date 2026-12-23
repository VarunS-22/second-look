/** Saves progress in this browser only. Nothing is sent anywhere. */
import type { LichessGame } from './lichess';

const KEY = 'second-look:v1';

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
  } catch {
    // Nothing was saved, so there is nothing to clear.
  }
}
