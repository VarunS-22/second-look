import { useEffect, useRef } from 'react';
import { Engine } from './engine';

/** Starts Stockfish the first time it's needed and stops it when you leave the screen. */
export function useEngine() {
  const engine = useRef<Promise<Engine>>(undefined);
  function stop() {
    void engine.current?.then((running) => running.stop(), () => {});
    engine.current = undefined;
  }
  useEffect(() => stop, []);
  return {
    get: () => (engine.current ??= Engine.start()),
    /** After a failure, the next question gets a fresh engine. */
    reset: stop,
  };
}
