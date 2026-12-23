import { useEffect, useMemo, useState } from 'react';
import { Engine, EngineError } from './engine';
import type { Evaluation } from './engine';
import { sideOf } from './game';
import type { LichessGame } from './lichess';
import { evaluateGame, findMoments, pickMoments } from './moments';
import * as storage from './storage';

/** Checks games with Stockfish, one at a time, and returns the moments that mattered. */
export function useMoments(games: LichessGame[], username: string) {
  const [evaluations, setEvaluations] = useState<Record<string, Evaluation[]>>(storage.loadEvaluations);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const ids = games.map((game) => game.id).join();
  const ready = games.every((game) => evaluations[game.id]);

  useEffect(() => {
    const waiting = games.filter((game) => !evaluations[game.id]);
    if (!waiting.length) return;
    let cancelled = false;
    let engine: Engine | undefined;
    setError('');
    setProgress(0);

    (async () => {
      engine = await Engine.start();
      if (cancelled) return engine.stop();
      for (const [i, game] of waiting.entries()) {
        const result = await evaluateGame(engine, game, sideOf(game, username), (fraction) => {
          if (!cancelled) setProgress((i + fraction) / waiting.length);
        });
        if (cancelled) return;
        // Saved after each game, so an interruption never costs more than one.
        storage.saveEvaluation(game.id, result);
        setEvaluations((known) => ({ ...known, [game.id]: result }));
      }
      engine.stop();
    })().catch((problem) => {
      engine?.stop();
      if (cancelled) return;
      setError(problem instanceof EngineError ? problem.message : 'Something went wrong checking these games.');
    });

    return () => {
      cancelled = true;
      engine?.stop();
    };
    // Finished games are left out on purpose: saving one must not restart the engine.
  }, [ids, username, attempt]);

  const moments = useMemo(
    () => (ready ? pickMoments(games.flatMap((game) => findMoments(game, username, evaluations[game.id]))) : []),
    [ids, username, ready],
  );

  return {
    ready,
    progress,
    error,
    moments,
    retry: () => setAttempt((n) => n + 1),
    forget: () => setEvaluations({}),
  };
}
