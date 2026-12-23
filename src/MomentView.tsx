import { useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './Board';
import type { Arrow } from './Board';
import { Engine } from './engine';
import type { Position } from './game';
import { opponentOf } from './KeyMoments';
import { LESSONS, forcingMoves, isForcing, judge, lessonFor, momentKey, play, playLine } from './lesson';
import type { Answer, Verdict } from './lesson';
import type { Color, LichessGame } from './lichess';
import { outcome } from './moments';
import type { Moment, Option } from './moments';

const name = (color: Color) => (color === 'white' ? 'White' : 'Black');
const arrow = ({ from, to }: { from: string; to: string }, colour: Arrow['colour']): Arrow => ({ from, to, colour });

/** "Nxe2, which wins a knight" */
function Described({ option }: { option: Option }) {
  const result = outcome(option);
  return <><strong>{option.san}</strong>{result && `, which ${result}`}</>;
}

/** Starts Stockfish the first time it's needed and stops it when you leave. */
function useEngine() {
  const engine = useRef<Promise<Engine>>(undefined);
  useEffect(
    () => () => {
      void engine.current?.then((running) => running.stop(), () => {});
      engine.current = undefined;
    },
    [],
  );
  return {
    get: () => (engine.current ??= Engine.start()),
    /** After a failure, the next question gets a fresh engine. */
    reset: () => {
      void engine.current?.then((running) => running.stop(), () => {});
      engine.current = undefined;
    },
  };
}

interface StepProps {
  moment: Moment;
  answer: Answer;
  onAnswer: (answer: Answer) => void;
}

/** Step 1: find every check and capture you had. */
function Scan({ moment, answer, onAnswer }: StepProps) {
  const all = useMemo(() => forcingMoves(moment.before.fen), [moment]);
  const [found, setFound] = useState(answer.found);
  const [message, setMessage] = useState('');
  const [nudged, setNudged] = useState(false);
  const [finished, setFinished] = useState(false);
  const missed = all.filter((move) => !found.includes(move.san));

  function onMove(from: string, to: string) {
    const move = all.find((option) => option.from === from && option.to === to);
    if (!move) {
      setMessage(`${play(moment.before.fen, from, to)?.move?.san} isn't a check or a capture. Look only for those.`);
    } else if (found.includes(move.san)) {
      setMessage(`You already have ${move.san}.`);
    } else {
      const next = [...found, move.san];
      setFound(next);
      onAnswer({ ...answer, found: next, total: all.length });
      setMessage(next.length === all.length ? "That's all of them." : `Yes, ${move.san}. Any more?`);
      if (next.length === all.length) setFinished(true);
    }
  }

  function onDone() {
    if (missed.length && !nudged) {
      setNudged(true);
      setMessage(`There ${missed.length === 1 ? 'is 1 more' : `are ${missed.length} more`}. Take a second look.`);
    } else {
      setFinished(true);
      if (!all.length) setMessage("Right, there weren't any. Then the question is which piece to improve.");
      else if (missed.length) setMessage(`You missed ${missed.map((move) => move.san).join(', ')}, shown in blue.`);
    }
  }

  const arrows = useMemo(
    () => [
      ...all.filter((move) => found.includes(move.san)).map((move) => arrow(move, 'green')),
      ...(finished ? missed.map((move) => arrow(move, 'blue')) : []),
    ],
    [found, finished],
  );

  return (
    <>
      <Board
        position={moment.before}
        orientation={moment.side}
        arrows={arrows}
        onMove={finished ? undefined : onMove}
      />
      <h1>Find every check and capture you had</h1>
      <p aria-live="polite">{message || 'Tap a piece, then where it would go. Good or bad, find them all.'}</p>
      {finished ? (
        <button
          className="primary wide"
          onClick={() => onAnswer({ ...answer, step: 'choose', found, total: all.length })}
        >
          Next: choose a move
        </button>
      ) : (
        <button className="wide" onClick={onDone}>{found.length ? "That's all I see" : "I don't see any"}</button>
      )}
    </>
  );
}

/** Step 2: choose a move and see how your opponent could answer it. */
function Choose({ moment, answer, onAnswer }: StepProps) {
  const engine = useEngine();
  const [choice, setChoice] = useState<Position>();
  const [verdict, setVerdict] = useState<Verdict>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const latest = useRef<Position>(undefined);
  const them = name(moment.side === 'white' ? 'black' : 'white');
  const san = choice?.move?.san;

  async function onMove(from: string, to: string) {
    const position = play(moment.before.fen, from, to);
    if (!position) return;
    latest.current = position;
    setChoice(position);
    setVerdict(undefined);
    setFailed(false);
    try {
      const result = await judge(moment, position, engine.get);
      if (latest.current !== position) return;
      setVerdict(result);
      if (!result.good) setTries((n) => n + 1);
    } catch {
      engine.reset();
      if (latest.current === position) setFailed(true);
    }
  }

  function again() {
    latest.current = undefined;
    setChoice(undefined);
    setVerdict(undefined);
    setFailed(false);
  }

  function next(solved: boolean) {
    // Guessing the reply is only fair if it's a check or capture you haven't just been shown.
    const seen = verdict && !verdict.good && san === moment.after.move!.san;
    const ask = moment.reply && isForcing(moment.reply.san) && !seen;
    onAnswer({ ...answer, solved, step: ask ? 'reply' : 'review' });
  }

  const arrows = useMemo(
    () => (verdict && !verdict.good && verdict.reply ? [arrow(verdict.reply, 'red')] : []),
    [verdict],
  );

  return (
    <>
      <Board
        position={choice ?? moment.before}
        orientation={moment.side}
        arrows={arrows}
        onMove={choice ? undefined : onMove}
      />
      <h1>{choice ? `You chose ${san}` : 'What would you play now?'}</h1>
      <div aria-live="polite">
        {!choice && <p>Before you decide, picture {them}'s checks and captures after your move.</p>}
        {choice && !verdict && !failed && <p>Checking…</p>}
        {failed && <p>Stockfish couldn't check that move. You can try again or carry on.</p>}
        {verdict?.good && (
          <p>
            {san === moment.better.san ? (
              <>That's the strongest move{outcome(moment.better) && <>. It {outcome(moment.better)}</>}.</>
            ) : (
              <>Good choice. It's about as strong as the best move, {moment.better.san}.</>
            )}
          </p>
        )}
        {verdict && !verdict.good && (
          <p>
            {san === moment.after.move!.san && "That's what you played in the game. "}
            {verdict.reply ? <>{them} could answer <Described option={verdict.reply} />.</> : 'There was something better.'}
          </p>
        )}
      </div>
      {verdict?.good ? (
        <button className="primary wide" onClick={() => next(tries === 0)}>Continue</button>
      ) : (
        <>
          {(verdict || failed) && <button className="primary wide" onClick={again}>Try another move</button>}
          {(tries > 0 || failed) && <button className="wide" onClick={() => next(false)}>Show me the answer</button>}
          {!choice && !tries && <button className="wide" onClick={() => next(false)}>I'm not sure</button>}
        </>
      )}
    </>
  );
}

/** Step 3: see your real move from the other side of the board. */
function Reply({ moment, answer, onAnswer }: StepProps) {
  const [guess, setGuess] = useState<string | null>();
  const reply = moment.reply!;
  const them = name(moment.side === 'white' ? 'black' : 'white');
  const played = moment.after.move!.san;
  const answered = guess !== undefined;
  const arrows = useMemo(() => (answered ? [arrow(reply, 'red')] : []), [answered]);

  return (
    <>
      <Board
        position={moment.after}
        orientation={moment.side}
        arrows={arrows}
        onMove={answered ? undefined : (from, to) => setGuess(play(moment.after.fen, from, to)?.move?.san ?? null)}
      />
      <h1>In the game you played {played}. What's {them}'s best check or capture?</h1>
      <p aria-live="polite">
        {!answered && <>Play it for {them}.</>}
        {answered && (guess === reply.san ? "That's it: " : guess ? `${guess} is possible, but the best is ` : 'It was ')}
        {answered && <><Described option={reply} />.</>}
      </p>
      {answered ? (
        <button className="primary wide" onClick={() => onAnswer({ ...answer, step: 'review' })}>What to take away</button>
      ) : (
        <button className="wide" onClick={() => setGuess(null)}>Show me</button>
      )}
    </>
  );
}

const LINE_LENGTH = 5;

/** Step 4: the takeaway, with both lines to play through. */
function Review({ moment, answer, onAgain, next }: { moment: Moment; answer: Answer; onAgain: () => void; next: string }) {
  const { better, reply } = moment;
  const played = moment.after.move!.san;
  const [showing, setShowing] = useState<'played' | 'better'>('better');
  const [step, setStep] = useState(0);
  const option = showing === 'better' ? better : reply;
  const start = showing === 'better' ? moment.before : moment.after;
  const positions = useMemo(
    () => [start, ...(option ? playLine(start.fen, option.line.slice(0, LINE_LENGTH)) : [])],
    [showing, moment],
  );
  const arrows = useMemo(
    () => (step === 0 && option ? [arrow(option, showing === 'better' ? 'green' : 'red')] : []),
    [step, showing, moment],
  );
  const show = (which: 'played' | 'better') => {
    setShowing(which);
    setStep(0);
  };

  return (
    <>
      <Board position={positions[step]} orientation={moment.side} arrows={arrows} />
      <div className="toggle" role="group" aria-label="Show on the board">
        <button aria-pressed={showing === 'better'} onClick={() => show('better')}>Better: {better.san}</button>
        <button aria-pressed={showing === 'played'} onClick={() => show('played')}>After {played}</button>
      </div>
      {positions.length > 1 && (
        <div className="line" role="group" aria-label="How it could go">
          <button onClick={() => setStep(step - 1)} disabled={step === 0} aria-label="Back">‹</button>
          <span>
            {positions.slice(1).map((position, i) => (
              <button key={i} aria-current={step === i + 1 || undefined} onClick={() => setStep(i + 1)}>
                {position.move!.san}
              </button>
            ))}
          </span>
          <button onClick={() => setStep(step + 1)} disabled={step === positions.length - 1} aria-label="Forward">›</button>
        </div>
      )}
      <p>
        {showing === 'better' ? (
          <><strong>{better.san}</strong> was the strongest move{outcome(better) && <>. It {outcome(better)}</>}.</>
        ) : reply ? (
          <>
            {name(moment.after.turn)}'s best answer was <Described option={reply} />.{' '}
            {moment.replyFound ? 'Your opponent found it.' : "Your opponent didn't play it."}
          </>
        ) : (
          'This ended the game.'
        )}{' '}
        Your winning chances were {Math.round(moment.chanceBefore)}% before {played} and{' '}
        {Math.round(moment.chanceAfter)}% after.
      </p>
      <p className="habit">{LESSONS[lessonFor(moment)].habit}</p>
      {answer.total > 0 && (
        <p className="muted small">You found {answer.found.length} of {answer.total} checks and captures.</p>
      )}
      <a className="button primary wide" href={next}>{next === '#finish' ? 'Finish the lesson' : 'Next moment'}</a>
      <button className="wide" onClick={onAgain}>Do this one again</button>
    </>
  );
}

interface Props {
  moments: Moment[];
  index: number;
  games: LichessGame[];
  answers: Record<string, Answer>;
  onAnswer: (answer: Answer) => void;
}

const STEPS = ['scan', 'choose', 'reply', 'review'] as const;
const FRESH: Answer = { step: 'scan', found: [], total: 0 };

/** One moment as a short lesson, one question per screen. */
export function MomentView({ moments, index, games, answers, onAnswer }: Props) {
  const moment = moments[index];
  const answer = answers[momentKey(moment)] ?? FRESH;
  const undone = moments.findIndex((m, i) => i !== index && answers[momentKey(m)]?.step !== 'review');
  // Go forwards first, then back to anything skipped.
  const ahead = moments.findIndex((m, i) => i > index && answers[momentKey(m)]?.step !== 'review');
  const next = ahead !== -1 ? ahead : undone;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [answer.step]);

  const props = { moment, answer, onAnswer };
  return (
    <main className="moment">
      <nav aria-label="Lesson">
        <a href="#">‹ Home</a>
        <span className="muted">
          Moment {index + 1} of {moments.length}, step {STEPS.indexOf(answer.step) + 1} of {STEPS.length}
        </span>
      </nav>
      <p className="muted">
        Move {moment.moveNumber} against {opponentOf(moment, games)}. You are {name(moment.side)}.
      </p>
      {answer.step === 'scan' && <Scan {...props} />}
      {answer.step === 'choose' && <Choose {...props} />}
      {answer.step === 'reply' && <Reply {...props} />}
      {answer.step === 'review' && (
        <Review
          moment={moment}
          answer={answer}
          onAgain={() => onAnswer(FRESH)}
          next={next === -1 ? '#finish' : `#moment/${next + 1}`}
        />
      )}
    </main>
  );
}
