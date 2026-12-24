import { useEffect, useMemo, useState } from 'react';
import type { Evaluation } from './engine';
import type { LichessGame } from './lichess';
import { findFixed, habitsOf, loadBook, practiceStart, reviewOpening } from './openings';
import type { Book, Fixed, OpeningReport } from './openings';
import type { Position } from './game';

export interface OpeningLesson {
  report: OpeningReport;
  fixed?: Fixed;
  /** Other games where you had the same position and made the same slip. */
  repeats: number;
  start?: Position;
}

/** Follows each game through the opening book and compares it with your earlier games. */
export function useOpenings(
  games: LichessGame[],
  allGames: LichessGame[],
  username: string,
  evaluations: Record<string, Evaluation[]>,
  enabled: boolean,
) {
  const [book, setBook] = useState<Book>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setFailed(false);
    loadBook().then(
      (loaded) => { if (!cancelled) setBook(loaded); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [enabled, attempt]);

  const lessons = useMemo<OpeningLesson[]>(() => {
    if (!book || !enabled) return [];
    const habits = habitsOf(allGames, username);
    return games.map((game) => {
      const report = reviewOpening(book, game, username, evaluations[game.id]);
      const { slip } = report;
      const sameSlip = slip
        ? (habits.get(slip.key) ?? []).filter(({ gameId, san }) => gameId !== game.id && san === slip.after.move!.san)
        : [];
      return {
        report,
        fixed: findFixed(report, habits, game.createdAt),
        repeats: sameSlip.length,
        start: practiceStart(book, report),
      };
    });
  }, [book, enabled, games, allGames, username]);

  return { book, failed, lessons, retry: () => setAttempt((n) => n + 1) };
}
