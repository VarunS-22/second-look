import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from './Board';
import type { Arrow } from './Board';
import { isExplained, problemsWith, reasonsFor, sentence, tellStory } from './explain';
import type { Why } from './explain';
import type { Position } from './game';
import { opponentOf } from './KeyMoments';
import { LearnView } from './LearnView';
import { LESSONS, explainMoment, forcingMoves, isForcing, judge, lessonFor, momentKey, play } from './lesson';
import type { Answer, Verdict } from './lesson';
import type { Color, LichessGame } from './lichess';
import { outcome } from './moments';
import type { Moment, Option } from './moments';
import { StageContext, useStage } from './stage';
import type { Scene } from './stage';
import { useEngine } from './useEngine';
import { useStory } from './useStory';

const name = (color: Color) => (color === 'white' ? 'White' : 'Black');
const arrow = ({ from, to }: { from: string; to: string }, colour: Arrow['colour']): Arrow => ({ from, to, colour });

/** "Nxe2, which wins a knight" */
function Described({ option }: { option: Option }) {
  const result = outcome(option);
  return <><strong>{option.san}</strong>{result && `, which ${result}`}</>;
}

/** The move that led to a position, with everything chess.js knows about it. */
const moveInto = (fen: string, position: Position) =>
  new Chess(fen).move({ from: position.move!.from, to: position.move!.to, promotion: 'q' });

interface StepProps {
  moment: Moment;
  why: Why;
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

  useStage({ position: moment.before, arrows, onMove: finished ? undefined : onMove });

  return (
    <>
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
  const seenReply = useRef(false);
  const them = name(moment.side === 'white' ? 'black' : 'white');
  const san = choice?.move?.san;
  const story = useMemo(
    () =>
      choice && verdict && !verdict.good
        ? tellStory(moment.before.fen, [moveInto(moment.before.fen, choice).lan, ...(verdict.reply?.line ?? [])], moment.side)
        : undefined,
    [choice, verdict],
  );
  const problems = useMemo(
    () => (story ? problemsWith(moment.before.fen, moveInto(moment.before.fen, choice!)) : []),
    [story],
  );
  const strengths = useMemo(
    () => (verdict?.good ? sentence(reasonsFor(moment.before.fen, moveInto(moment.before.fen, choice!)).slice(0, 3)) : ''),
    [verdict],
  );

  async function onMove(from: string, to: string) {
    const position = play(moment.before.fen, from, to);
    if (!position) return;
    latest.current = position;
    setChoice(position);
    playback.restart();
    setVerdict(undefined);
    setFailed(false);
    try {
      const result = await judge(moment, position, engine.get);
      if (latest.current !== position) return;
      setVerdict(result);
      if (!result.good) setTries((n) => n + 1);
      if (position.move!.san === moment.after.move!.san) seenReply.current = true;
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

  function next() {
    // Guessing the reply is only fair if it's a check or capture you haven't already been shown.
    const ask = moment.reply && isForcing(moment.reply.san) && !seenReply.current;
    onAnswer({ ...answer, solved: tries === 0, step: ask ? 'reply' : 'review' });
  }
  const showAnswer = () => onAnswer({ ...answer, solved: false, step: 'review' });

  const words = (
    <>
      <h1>{choice ? `You chose ${san}` : 'What would you play now?'}</h1>
      <div aria-live="polite">
        {!choice && <p>Before you decide, picture {them}'s checks and captures after your move.</p>}
        {choice && !verdict && !failed && <p>Checking…</p>}
        {failed && <p>Stockfish couldn't check that move. You can try again or carry on.</p>}
        {verdict?.good && (
          <p>
            {san === moment.better.san
              ? "That's the strongest move. "
              : `Good choice. It's about as strong as the best move, ${moment.better.san}. `}
            {strengths}
          </p>
        )}
        {story && (
          <p>
            {san === moment.after.move!.san && "That's what you played in the game. "}
            {problems.length
              ? problems.join(' ')
              : story.net < 0
                ? `It gives ${them} a way to win something. Play it out to see how.`
                : 'Nothing is lost straight away, but you had something better.'}
          </p>
        )}
      </div>
    </>
  );
  const playback = useStory({
    main: story,
    before: moment.before,
    mine: moment.side,
    firstStep: 0,
    intro: words,
    end: { label: 'Show me the answer', go: showAnswer },
  });
  useStage({
    position: story ? playback.position : (choice ?? moment.before),
    onMove: choice ? playback.onTry : onMove,
  });

  return (
    <>
      {playback.view ?? words}
      {verdict?.good ? (
        <button className="primary wide" onClick={next}>Continue</button>
      ) : (
        <>
          {(verdict || failed) && <button className="wide" onClick={again}>Try another move</button>}
          {(tries > 0 || failed) && !playback.atEnd && <button className="wide" onClick={showAnswer}>Show me the answer</button>}
          {!choice && !tries && <button className="wide" onClick={showAnswer}>I'm not sure, show me</button>}
        </>
      )}
    </>
  );
}

/** Step 3: see your real move from the other side of the board. */
function Reply({ moment, why, answer, onAnswer }: StepProps) {
  const [guess, setGuess] = useState<string | null>();
  const reply = moment.reply!;
  const them = name(moment.side === 'white' ? 'black' : 'white');
  const played = moment.after.move!.san;
  const answered = guess !== undefined;
  const finish = () => onAnswer({ ...answer, step: 'review' });
  const words = (
    <>
      <h1>In the game you played {played}. What's {them}'s best check or capture?</h1>
      <p aria-live="polite">
        {!answered && <>Play it for {them}.</>}
        {answered && (guess === reply.san ? "That's it: " : guess ? `${guess} is possible, but the best is ` : 'It was ')}
        {answered && <><Described option={reply} />.</>}
      </p>
    </>
  );
  const playback = useStory({
    main: why.chosenStory,
    before: moment.before,
    mine: moment.side,
    firstStep: 0,
    intro: words,
    end: { label: 'What to take away', go: finish },
  });
  const arrows = useMemo(() => (answered && playback.step === 0 ? [arrow(reply, 'red')] : []), [answered, playback.step]);
  useStage({
    position: playback.position,
    arrows,
    onMove: answered ? playback.onTry : (from, to) => setGuess(play(moment.after.fen, from, to)?.move?.san ?? null),
  });

  return (
    <>
      {answered ? playback.view : words}
      {answered ? (
        !playback.atEnd && <button className="wide" onClick={finish}>What to take away</button>
      ) : (
        <button className="wide" onClick={() => setGuess(null)}>Show me</button>
      )}
    </>
  );
}

interface ReviewProps extends Omit<StepProps, 'onAnswer'> {
  onAgain: () => void;
  next: string;
  here: string;
}

/** Step 4: why one move was strong and the other wasn't, with both played out. */
function Review({ moment, why, answer, onAgain, next, here }: ReviewProps) {
  const { better } = moment;
  const played = moment.after.move!.san;
  const [showing, setShowing] = useState<'played' | 'better'>('better');
  const isBetter = showing === 'better';
  const story = isBetter ? why.betterStory : why.chosenStory;
  const show = (which: 'played' | 'better') => {
    setShowing(which);
    playback.restart();
  };
  const words = (
    <>
      {isBetter ? (
        <>
          <h1>Why {better.san} is strong</h1>
          {why.strengths.length > 0 && (
            <ul className="reasons">
              {why.strengths.map((reason) => <li key={reason}>{sentence([reason])}</li>)}
            </ul>
          )}
          {why.comparison.length > 0 && (
            <p>A few moves later, compared with {played}: {why.comparison.join(', and ')}.</p>
          )}
          {why.strengths.length > 0 && why.chosenStory.net < 0 && why.betterStory.net >= 0 && (
            <p>It also avoids losing material, which {played} does.</p>
          )}
          {!why.strengths.length && !why.comparison.length && (
            <p>{why.betterStory.net > 0 ? 'Play it out to see what it wins.' : 'Its point is what it avoids. Look at your move to see.'}</p>
          )}
        </>
      ) : (
        <>
          <h1>Why {played} is weaker</h1>
          {why.problems.map((problem) => <p key={problem}>{problem}</p>)}
          {why.verdict && <p>{why.verdict}</p>}
          {!why.problems.length && !why.verdict && (
            <p>
              {why.chosenStory.net < 0
                ? `It gives ${name(moment.after.turn)} a way to win something. Play it out to see how.`
                : why.comparison.length
                  ? `Nothing is lost, but after ${better.san}, ${why.comparison.join(', and ')}.`
                  : 'Nothing is lost straight away.'}
            </p>
          )}
          {moment.reply && (
            <p className="muted small">
              {moment.replyFound ? 'Your opponent found the best answer.' : "Your opponent didn't find the best answer, so you got away with it."}
            </p>
          )}
        </>
      )}
      {!isExplained(why) && (
        <p className="muted">
          This one is subtle: the difference builds up slowly over many moves. Don't worry if you can't see it.
        </p>
      )}
    </>
  );
  const playback = useStory({
    main: story,
    before: moment.before,
    mine: moment.side,
    intro: words,
    end: isBetter
      ? { label: `Now see your move, ${played} ›`, go: () => show('played') }
      : { label: next === '#finish' ? 'Finish the lesson' : 'Next moment ›', go: () => { location.hash = next; } },
  });
  const arrows = useMemo(
    () => (playback.atStart ? [isBetter ? arrow(better, 'green') : arrow(moment.after.move!, 'red')] : []),
    [playback.atStart, showing],
  );
  useStage({ position: playback.position, arrows, onMove: playback.onTry });

  return (
    <>
      <div className="toggle" role="group" aria-label="Which move to look at">
        <button aria-pressed={isBetter} onClick={() => show('better')}>Better: {better.san}</button>
        <button aria-pressed={!isBetter} onClick={() => show('played')}>You: {played}</button>
      </div>
      {playback.view}
      <p className="habit">{LESSONS[lessonFor(moment)].habit}</p>
      <a className="button wide" href={`${here}/learn`}>How do I do that?</a>
      {!isForcing(better.san) && lessonFor(moment) !== 'plan' && (
        <a className="button wide" href={`${here}/pieces`}>Which of my pieces needs help here?</a>
      )}
      <p className="muted small">
        Your winning chances: {Math.round(moment.chanceBefore)}% before {played}, {Math.round(moment.chanceAfter)}% after.
        {answer.total > 0 && ` You found ${answer.found.length} of ${answer.total} checks and captures.`}
      </p>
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
  /** Which skill to teach instead of asking questions, if any. */
  learning?: 'learn' | 'pieces';
}

const STEPS = ['scan', 'choose', 'reply', 'review'] as const;
const FRESH: Answer = { step: 'scan', found: [], total: 0 };

/** One moment as a short lesson, one question per screen. */
export function MomentView({ moments, index, games, answers, onAnswer, learning }: Props) {
  const moment = moments[index];
  const answer = answers[momentKey(moment)] ?? FRESH;
  const undone = moments.findIndex((m, i) => i !== index && answers[momentKey(m)]?.step !== 'review');
  // Go forwards first, then back to anything skipped.
  const ahead = moments.findIndex((m, i) => i > index && answers[momentKey(m)]?.step !== 'review');
  const next = ahead !== -1 ? ahead : undone;

  const why = explainMoment(moment);
  const [scene, setScene] = useState<Scene>({ position: moment.before });

  // The newest message is always at the top, so go back there whenever something happens.
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [answer.step, learning, scene.position]);

  const props = { moment, why, answer, onAnswer };
  const here = `#moment/${index + 1}`;
  return (
    <StageContext value={setScene}>
    <main className="moment lesson">
      <nav aria-label="Lesson">
        {learning ? <a href={here}>‹ Back</a> : <a href="#">‹ Home</a>}
        <span className="muted small">
          Moment {index + 1} of {moments.length}
          {!learning && `, step ${STEPS.indexOf(answer.step) + 1} of ${STEPS.length}`}
          <br />
          Move {moment.moveNumber} vs {opponentOf(moment, games)}, you're {name(moment.side)}
        </span>
      </nav>
      <Board {...scene} orientation={moment.side} />
      <div className="lesson-panel" ref={panel}>
      {learning ? (
        <LearnView lesson={learning === 'pieces' ? 'plan' : lessonFor(moment)} moment={moment} back={here} />
      ) : answer.step === 'scan' ? (
        <Scan {...props} />
      ) : answer.step === 'choose' ? (
        <Choose {...props} />
      ) : answer.step === 'reply' ? (
        <Reply {...props} />
      ) : (
        <Review
          moment={moment}
          why={why}
          answer={answer}
          onAgain={() => onAnswer(FRESH)}
          next={next === -1 ? '#finish' : `#moment/${next + 1}`}
          here={here}
        />
      )}
      </div>
    </main>
    </StageContext>
  );
}
