import { useEffect, useMemo, useState } from 'react';
import { Engine, EngineError } from './engine';
import type { Evaluation } from './engine';
import { sideOf } from './game';
import type { LichessGame } from './lichess';
import { evaluateGame, findMoments, pickMoments } from './moments';
import * as storage from './storage';

/** Which game is being checked and how far along it is. Game 0 means Stockfish is still loading. */
interface Status {
  game: number;
  fraction: number;
}
const LOADING: Status = { game: 0, fraction: 0 };

/** Checks games with Stockfish, one at a time, and returns the moments that mattered. */
export function useMoments(games: LichessGame[], username: string) {
  const [evaluations, setEvaluations] = useState<Record<string, Evaluation[]>>(storage.loadEvaluations);
  const [status, setStatus] = useState<Status>(LOADING);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const ids = games.map((game) => game.id).join();
  const ready = games.every((game) => evaluations[game.id]);

  useEffect(() => {
    const waiting = games.filter((game) => !evaluations[game.id]);
    if (!waiting.length) return;
    let cancelled = false;
    let engine: Engine | undefined;
    let answers = 0;
    const started = performance.now();
    setError('');
    setStatus(LOADING);

    async function checkAll() {
      const current = await Engine.start();
      if (cancelled) return current.stop();
      engine = current;
      while (waiting.length) {
        const game = waiting[0];
        const number = games.indexOf(game) + 1;
        const result = await evaluateGame(current, game, sideOf(game, username), {
          known: storage.loadUnfinished(game.id),
          onQuick: (results) => {
            if (!cancelled) storage.saveUnfinished(game.id, results);
          },
          onProgress: (fraction) => {
            answers++;
            if (!cancelled) setStatus({ game: number, fraction });
          },
        });
        if (cancelled) return;
        storage.saveEvaluation(game.id, result);
        setEvaluations((known) => ({ ...known, [game.id]: result }));
        waiting.shift();
      }
      current.stop();
      setStatus(LOADING);
      setSeconds(Math.round((performance.now() - started) / 1000));
    }

    (async () => {
      // Phones sometimes pause or kill background work. If Stockfish stalls, start a
      // fresh one and carry on, but give up if it fails again without any progress.
      let answersAtLastFailure = -1;
      while (!cancelled) {
        try {
          return await checkAll();
        } catch (problem) {
          engine?.stop();
          if (cancelled) return;
          if (!(problem instanceof EngineError) || answers === answersAtLastFailure) {
            setError(problem instanceof EngineError ? problem.message : 'Something went wrong checking these games.');
            return;
          }
          answersAtLastFailure = answers;
          setStatus(LOADING);
        }
      }
    })();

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
    evaluations,
    status,
    error,
    seconds,
    moments,
    retry: () => setAttempt((n) => n + 1),
    forget: () => setEvaluations({}),
  };
}
