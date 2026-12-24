import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Chess } from 'chess.js';
import type { Evaluation, Limit } from './engine';
import { tellStory } from './explain';
import type { Mover, Story } from './explain';
import type { Position } from './game';
import { play } from './lesson';
import type { Color } from './lichess';
import { CAREFUL, finished } from './moments';
import { toPosition } from './positions';
import { weighReply } from './replies';
import type { Reply } from './replies';
import { useEngine } from './useEngine';

/** Three moves at once need a longer look than one. */
const COMPARE: Limit = { nodes: 90_000, ms: 2_500 };
const OPTIONS = 3;

const STANDING: Record<Reply['standing'], string> = {
  best: 'Their best',
  close: 'Nearly as good',
  worse: 'Worse for them',
};

/** A side line: what happens if someone plays something else. */
interface Branch {
  id: number;
  title: string;
  story: Story;
  step: number;
  /** The step where it leaves the line you came from. */
  start: number;
  state?: 'thinking' | 'failed';
  reply?: Reply;
}

interface Options {
  main: Story | undefined;
  before: Position;
  mine: Color;
  /** Where to begin. -1 is the position before the first move. */
  firstStep?: number;
  /** What to say at the beginning, before any moves are played. */
  intro: ReactNode;
  /** What the big button does once the line has been played out. */
  end: { label: string; go: () => void };
}

/**
 * Plays a line out one move at a time, with the newest message on top. Later moves stay
 * hidden until you get there, so you can try to guess them. Whenever it's your opponent's
 * turn, you can play a reply for them and see whether it works.
 */
export function useStory({ main, before, mine, firstStep = -1, intro, end }: Options) {
  const engine = useEngine();
  const [mainStep, setMainStep] = useState(firstStep);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [compared, setCompared] = useState<{ key: string; replies?: Reply[]; failed?: boolean }>();
  const [expected, setExpected] = useState('');
  const known = useRef(new Map<string, Promise<Evaluation[]>>());
  const nextId = useRef(0);

  const them = mine === 'white' ? 'Black' : 'White';
  const branch = branches.at(-1);
  const story = branch?.story ?? main;
  const step = branch?.step ?? mainStep;
  const last = story ? story.steps.length - 1 : -1;
  const at = story?.steps[step];
  const position = at?.position ?? before;
  const movesTo = (index: number) => story!.steps.slice(0, index + 1).map(({ uci }) => uci);
  const key = story ? movesTo(step).join(' ') : '';
  const atStart = !branch && step === firstStep;
  const theirTurn = position.turn !== mine;

  function restart() {
    setMainStep(firstStep);
    setBranches([]);
    setExpected('');
  }

  function go(next: number) {
    setExpected('');
    if (branch) setBranches([...branches.slice(0, -1), { ...branch, step: next }]);
    else setMainStep(next);
  }

  /** The best few moves in a position. Asked once, then remembered. */
  function bestMoves(fen: string): Promise<Evaluation[]> {
    let answer = known.current.get(fen);
    if (!answer) {
      answer = engine.get().then((running) => running.evaluateOptions(fen, COMPARE, OPTIONS));
      known.current.set(fen, answer);
      answer.catch(() => known.current.delete(fen));
    }
    return answer;
  }

  /** Evaluates one move, whether or not it's among the best few. */
  async function evaluateMove(from: Position, uci: string, best: Evaluation[] = []): Promise<Evaluation> {
    const listed = best.find(({ line }) => line[0] === uci);
    if (listed) return listed;
    const after = toPosition(new Chess(from.fen).move(uci));
    const evaluation = finished(after) ?? (await (await engine.get()).evaluate(after.fen, CAREFUL));
    return { ...evaluation, line: [uci, ...evaluation.line] };
  }

  /** Follows a different move from the position on the board. */
  async function explore(uci: string, by: Mover, from: Position, sofar: string[]) {
    const id = nextId.current++;
    const start = sofar.length;
    const { san } = new Chess(from.fen).move(uci);
    const title = by === 'you' ? `If you play ${san}` : `If ${them} plays ${san}`;
    // Show the move straight away, and fill in the rest once Stockfish has answered.
    const opening = tellStory(before.fen, [...sofar, uci], mine, start);
    setExpected('');
    setBranches((open) => [...open, { id, title, story: opening, step: start, start, state: 'thinking' }]);
    // If you've already gone back, there's nothing left to fill in.
    const update = (change: Partial<Branch>) =>
      setBranches((open) => open.map((one) => (one.id === id ? { ...one, state: undefined, ...change } : one)));
    try {
      if (by === 'you') {
        const { line } = await evaluateMove(from, uci);
        update({ story: tellStory(before.fen, [...sofar, ...line], mine, start) });
      } else {
        const best = await bestMoves(from.fen);
        const reply = weighReply(before.fen, sofar, await evaluateMove(from, uci, best), best[0], mine);
        update({ story: reply.story, reply });
      }
    } catch {
      engine.reset();
      update({ state: 'failed' });
    }
  }

  /** You played a reply for your opponent on the board. */
  function onTry(from: string, to: string) {
    const legal = play(position.fen, from, to);
    if (!legal || !story) return;
    const move = new Chess(position.fen).move({ from, to, promotion: 'q' });
    const next = story.steps[step + 1];
    if (next?.uci === move.lan) {
      go(step + 1);
      setExpected([key, move.lan].join(' ').trim());
    } else void explore(move.lan, 'them', position, movesTo(step));
  }

  /** Compares the move your opponent just made with their other choices. */
  async function compare() {
    const from = story!.steps[step - 1]?.position ?? before;
    const sofar = movesTo(step - 1);
    const shown = at!.uci;
    setCompared({ key });
    try {
      const best = await bestMoves(from.fen);
      const evaluations = best.some(({ line }) => line[0] === shown) ? best : [...best, await evaluateMove(from, shown)];
      const replies = evaluations.map((one) => weighReply(before.fen, sofar, one, best[0], mine));
      setCompared((open) => (open?.key === key ? { key, replies } : open));
    } catch {
      engine.reset();
      setCompared((open) => (open?.key === key ? { key, failed: true } : open));
    }
  }

  const untaken = at?.untaken;
  const theirMove = at && !theirTurn;
  const comparing = compared?.key === key ? compared : undefined;
  const playable = !!story && theirTurn && branch?.state !== 'thinking' && new Chess(position.fen).moves().length > 0;
  const reply = branch && step === branch.start ? branch.reply : undefined;
  const thinking = branch?.state === 'thinking';

  const forward =
    step < last || thinking
      ? { label: step < 0 ? 'Play it out ›' : theirTurn ? 'See their best reply ›' : 'Next move ›', go: () => go(step + 1) }
      : branch
        ? { label: 'Back to the main line', go: () => setBranches([]) }
        : end;

  const view = story && (
    <div className="story">
      <div className="story-controls">
        <button
          onClick={() => (branch && step === branch.start ? setBranches(branches.slice(0, -1)) : go(step - 1))}
          disabled={!branch && step < 0}
          aria-label="Back one move"
        >
          ‹
        </button>
        <button className="grow primary" onClick={forward.go} disabled={thinking}>{forward.label}</button>
      </div>
      <div className="message" aria-live="polite">
        {branch && (
          <p className="branch">
            <strong>{branch.title}</strong>
            {step < last && <button onClick={() => setBranches([])}>Main line</button>}
          </p>
        )}
        {expected === key && expected && <p><strong>That's the reply Stockfish expects too.</strong></p>}
        {atStart ? (
          intro
        ) : thinking ? (
          <p>Checking…</p>
        ) : reply ? (
          <p><strong>{STANDING[reply.standing]}.</strong> {reply.why}</p>
        ) : (
          at && <p><strong>{at.position.move!.san}</strong> {at.text}</p>
        )}
        {branch?.state === 'failed' && <p>Stockfish couldn't check that one. Go back and try again.</p>}
        {step === last && last >= 0 && !thinking && branch?.state !== 'failed' && (
          <p className="result-line">{branch?.reply?.outcome || story.result || (story.settled ? 'Nothing is won or lost straight away.' : "It isn't settled yet: pieces can still be taken here.")}</p>
        )}
      </div>
      {playable && !branch && step >= 0 && (
        <p className="try">Worried about a reply? Play it for {them} on the board.</p>
      )}
      {!thinking && (untaken || (theirMove && step >= 0)) && (
        <div className="asks">
          {theirMove && !comparing && <button onClick={compare}>Why this move?</button>}
          {untaken && story.steps[step + 1] && (
            <button onClick={() => explore(untaken.retake, untaken.by, position, movesTo(step))}>
              {untaken.by === 'you' ? 'Why not take back?' : "Why don't they take back?"}
            </button>
          )}
        </div>
      )}
      {comparing && !comparing.replies && (
        <p className="muted">{comparing.failed ? "Stockfish couldn't compare those." : `Comparing ${them}'s choices…`}</p>
      )}
      {comparing?.replies && (
        <div className="replies">
          <strong>{comparing.replies.length === 1 ? `${them} had only one legal move` : `What ${them} could play here`}</strong>
          <ul>
            {comparing.replies.map((option) => {
              const shown = option.uci === at!.uci;
              const from = story.steps[step - 1]?.position ?? before;
              return (
                <li key={option.uci}>
                  <button
                    disabled={shown}
                    aria-label={shown ? undefined : `Play out ${option.san}`}
                    onClick={() => explore(option.uci, 'them', from, movesTo(step - 1))}
                  >
                    <span><strong>{option.san}</strong> <small>{STANDING[option.standing]}{shown ? ', on the board now' : ''}</small></span>
                    <span>{option.why}{!shown && option.outcome && ` ${option.outcome}`}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {comparing.replies.length > 1 && <small>Tap one to play it out.</small>}
        </div>
      )}
      {step > 0 && (
        <ol className="earlier" aria-label="Earlier moves">
          {story.steps.slice(0, step).map(({ position: { move }, text }, i) => (
            <li key={i}><strong>{move!.san}</strong> {text}</li>
          )).reverse()}
        </ol>
      )}
      {!atStart && intro}
    </div>
  );

  return {
    position,
    atStart,
    /** Whether the main line has been played out, so the big button moves the lesson on. */
    atEnd: !!main && !branch && step >= last,
    /** The step on the main line, or nothing while looking at a side line. */
    step: branch ? undefined : step,
    /** Set when the board should accept a reply for your opponent. */
    onTry: playable && (step >= 0 || firstStep >= 0) ? onTry : undefined,
    restart,
    view,
  };
}
