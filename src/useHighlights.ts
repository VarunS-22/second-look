import { useEffect, useMemo, useState } from 'react';
import { Engine } from './engine';
import type { Evaluation } from './engine';
import { compareCandidates, findCandidates, findHighlights, pickHighlights } from './highlights';
import type { Comparisons } from './highlights';
import type { LichessGame } from './lichess';
import * as storage from './storage';

/**
 * Finds the good moves that mattered. This runs after the mistakes have been found,
 * so it never holds up the lesson.
 */
export function useHighlights(
  games: LichessGame[],
  username: string,
  evaluations: Record<string, Evaluation[]>,
  enabled: boolean,
) {
  const [comparisons, setComparisons] = useState<Record<string, Comparisons>>(storage.loadComparisons);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ids = games.map((game) => game.id).join();
  const ready = enabled && games.every((game) => comparisons[game.id]);

  useEffect(() => {
    const waiting = games.filter((game) => !comparisons[game.id]);
    if (!enabled || !waiting.length) return;
    let cancelled = false;
    let engine: Engine | undefined;
    setFailed(false);
    (async () => {
      try {
        engine = await Engine.start();
        for (const game of waiting) {
          if (cancelled) break;
          const result = await compareCandidates(engine, game, findCandidates(game, username, evaluations[game.id]));
          if (cancelled) break;
          storage.saveComparisons(game.id, result);
          setComparisons((known) => ({ ...known, [game.id]: result }));
        }
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        engine?.stop();
      }
    })();
    return () => {
      cancelled = true;
      engine?.stop();
    };
    // Finished games are left out on purpose: saving one must not restart the engine.
  }, [ids, username, enabled, attempt]);

  const highlights = useMemo(
    () =>
      ready
        ? pickHighlights(games.flatMap((game) => findHighlights(game, username, evaluations[game.id], comparisons[game.id])))
        : [],
    [ids, username, ready],
  );

  return {
    ready,
    failed,
    highlights,
    retry: () => setAttempt((n) => n + 1),
    forget: () => setComparisons({}),
  };
}
