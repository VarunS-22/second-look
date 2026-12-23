import { Chess } from 'chess.js';
import { useState } from 'react';
import { tellStory } from './explain';
import type { Story, StoryStep } from './explain';
import type { Position } from './game';
import type { Color } from './lichess';
import { CAREFUL, finished } from './moments';
import { useEngine } from './useEngine';

interface Aside {
  story: Story;
  by: 'you' | 'them';
}

/**
 * Plays a line out one move at a time, with a sentence for each. Later moves stay
 * hidden until you get there, so you can try to guess them.
 *
 * Returns the position to show on the board and the controls to go under it.
 * Step -1 is the position before the first move.
 */
export function useStory(main: Story | undefined, before: Position, mine: Color, firstStep = -1) {
  const engine = useEngine();
  const [step, setStep] = useState(firstStep);
  const [aside, setAside] = useState<Aside>();
  const [asideStep, setAsideStep] = useState(0);
  const [asking, setAsking] = useState<'thinking' | 'failed'>();

  function restart(at = firstStep) {
    setStep(at);
    setAside(undefined);
    setAsking(undefined);
  }

  /** Answers "why not take back?" by asking Stockfish what would follow. */
  async function ask({ by, before: fen, capture, retake }: NonNullable<StoryStep['untaken']>) {
    setAsking('thinking');
    try {
      const chess = new Chess(fen);
      chess.move(capture);
      chess.move(retake);
      const after = { fen: chess.fen(), turn: chess.turn() === 'w' ? 'white' : 'black', inCheck: chess.inCheck(), clock: {} } as const;
      const { line } = finished(after) ?? (await (await engine.get()).evaluate(after.fen, CAREFUL));
      setAside({ story: tellStory(fen, [capture, retake, ...line], mine), by });
      setAsideStep(1);
      setAsking(undefined);
    } catch {
      engine.reset();
      setAsking('failed');
    }
  }

  const story = aside?.story ?? main;
  const current = aside ? asideStep : step;
  const go = aside ? setAsideStep : (next: number) => {
    setStep(next);
    setAsking(undefined);
  };
  const last = story ? story.steps.length - 1 : -1;
  const untaken = !aside && story?.steps[current]?.untaken;

  const view = story && (
    <div className={aside ? 'story aside' : 'story'}>
      {aside && <strong>{aside.by === 'you' ? 'If you take back' : 'If they take back'}</strong>}
      <ol aria-live="polite">
        {story.steps.slice(0, current + 1).map(({ position, text }, i) => (
          <li key={i}>
            <button aria-current={i === current || undefined} onClick={() => go(i)}>
              <strong>{position.move!.san}</strong> <span>{text}</span>
            </button>
          </li>
        ))}
      </ol>
      {current >= last && (story.result || aside) && (
        <p className="result-line">{story.result || 'Nothing is lost straight away, but Stockfish prefers the other move.'}</p>
      )}
      {untaken && !asking && (
        <button className="why-not" onClick={() => ask(untaken)}>
          {untaken.by === 'you' ? 'Why not take back?' : "Why don't they take back?"}
        </button>
      )}
      {asking === 'thinking' && <p className="muted">Checking…</p>}
      {asking === 'failed' && <p className="muted">Stockfish couldn't check that one.</p>}
      <div className="story-controls">
        <button onClick={() => go(current - 1)} disabled={current < 0} aria-label="Back one move">‹</button>
        <button className="grow" onClick={() => go(current + 1)} disabled={current >= last}>
          {current >= last ? "That's the end" : current < 0 ? 'Play it out ›' : 'Next move ›'}
        </button>
      </div>
      {aside && <button onClick={() => setAside(undefined)}>Back to the main line</button>}
    </div>
  );

  return {
    position: story && current >= 0 ? story.steps[current].position : before,
    atStart: !aside && step < 0,
    step: aside ? undefined : step,
    restart,
    view,
  };
}
