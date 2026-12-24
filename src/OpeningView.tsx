import { Chess } from 'chess.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Arrow } from './Board';
import type { Evaluation } from './engine';
import { explain, problemsWith, reasonsFor, sentence, tellStory } from './explain';
import type { Position } from './game';
import { opponentOf } from './KeyMoments';
import { LessonShell } from './LessonShell';
import type { Color, LichessGame } from './lichess';
import { CAREFUL, finished } from './moments';
import { ideaOf } from './openingIdeas';
import { commonReplies, costOf, isSlip, theoryMove } from './openings';
import type { Book, BookMove, Turn } from './openings';
import { toPosition } from './positions';
import { useStage } from './stage';
import { useEngine } from './useEngine';
import type { OpeningLesson } from './useOpenings';
import { useStory } from './useStory';

const NAMES = { white: 'White', black: 'Black' };
const moveIn = (fen: string, uci: string) => new Chess(fen).move(uci);
const arrowFor = (uci: string, colour: Arrow['colour']): Arrow => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), colour });
const percent = (share: number) => `${Math.round(share * 100)}%`;
const moveNumber = (ply: number) => Math.ceil(ply / 2);
/**
 * "about half a pawn", because hundredths of a pawn mean little to most people.
 * Stockfish's scale stretches early in a game (a lost bishop can read as 8 pawns),
 * so big numbers become words.
 */
const pawns = (cost: number) =>
  cost >= 900 ? 'the game'
    : cost >= 250 ? 'a big advantage'
      : cost >= 150 ? 'about 2 pawns'
        : cost >= 75 ? 'about a pawn' : 'about half a pawn';

interface Grade {
  good: boolean;
  text: string;
  /** The strongest answer, when the move was a mistake. */
  reply?: string;
}

/** Judges a move by the book, asking Stockfish only when the book doesn't know it. */
function useGrader(book: Book, side: Color) {
  const engine = useEngine();
  const evaluate = async (position: Position): Promise<Evaluation> =>
    finished(position) ?? (await (await engine.get()).evaluate(position.fen, CAREFUL));

  async function grade(before: Position, uci: string): Promise<Grade> {
    const found = book.find(before.fen)!;
    const best = theoryMove(found, side);
    const move = moveIn(before.fen, uci);
    const known = found.moves.find((option) => option.uci === uci);
    const after = known ? undefined : await evaluate(toPosition(move));
    const cp = known?.cp ?? (after!.mate !== undefined ? Math.sign(after!.mate) * 1000 : after!.cp ?? 0);
    const cost = costOf(found, cp, side);
    const reasons = sentence(reasonsFor(before.fen, move).slice(0, 2));
    if (!isSlip(cost, known?.lines)) {
      const bestSan = moveIn(before.fen, best.uci).san;
      const praise =
        uci === best.uci ? "Yes, that's the main move." : known?.lines ? "Yes, that's a known move too." : `That's fine here. The usual move is ${bestSan}.`;
      return { good: true, text: `${praise} ${reasons}`.trim() };
    }
    const { line } = after ?? (await evaluate(toPosition(move)));
    const story = tellStory(before.fen, [uci, ...line], side);
    const reply = line[0] && moveIn(move.after, line[0]).san;
    const why = [
      `That gives away ${pawns(cost)}.`,
      problemsWith(before.fen, move)[0],
      reply && `Their best answer is ${reply}.`,
      story.net < 0 && story.result,
    ];
    return { good: false, text: why.filter(Boolean).join(' '), reply: line[0] };
  }
  return { grade, evaluate, reset: engine.reset };
}

interface Props {
  book: Book;
  lessons: OpeningLesson[];
  index: number;
  games: LichessGame[];
  evaluations: Record<string, Evaluation[]>;
  onPractised: (score: string) => void;
}

type Screen = 'start' | 'fix' | 'compare' | 'practice' | 'done';

/** One opening from your own game: what it's about, what to fix, and what they'll play next time. */
export function OpeningView({ book, lessons, index, games, evaluations, onPractised }: Props) {
  const lesson = lessons[index];
  const { report } = lesson;
  const [screen, setScreen] = useState<Screen>('start');
  const [score, setScore] = useState({ right: 0, asked: 0 });
  const next = index + 1 < lessons.length ? `#opening/${index + 2}` : '#';
  const shown = report.slip?.before ?? report.turns.at(-1)?.after ?? { fen: new Chess().fen(), turn: 'white', inCheck: false, clock: {} };
  const practise = () => setScreen(lesson.start ? 'practice' : 'done');

  return (
    <LessonShell
      start={shown}
      side={report.side}
      screen={screen}
      back={{ href: '#', label: 'Home' }}
      place={
        <>
          Opening {index + 1} of {lessons.length}
          <br />
          Your game vs {opponentOf(report, games)}, you're {NAMES[report.side]}
        </>
      }
    >
      {screen === 'start' && (
        <Start lesson={lesson} shown={shown} onNext={() => (report.slip ? setScreen('fix') : practise())} />
      )}
      {screen === 'fix' && <Fix book={book} slip={report.slip!} side={report.side} onNext={() => setScreen('compare')} />}
      {screen === 'compare' && (
        <Compare
          name={report.name}
          slip={report.slip!}
          side={report.side}
          replyLine={evaluations[report.gameId]?.[report.slip!.ply]?.line ?? []}
          onNext={practise}
          last={!lesson.start}
        />
      )}
      {screen === 'practice' && (
        <Practice
          book={book}
          start={lesson.start!}
          side={report.side}
          onDone={(result) => {
            setScore(result);
            onPractised(`${result.right} of ${result.asked}`);
            setScreen('done');
          }}
        />
      )}
      {screen === 'done' && (
        <>
          <Still position={lesson.start ?? shown} />
          <h1>{score.asked ? `You got ${score.right} of ${score.asked} first time` : "That's this opening done"}</h1>
          {report.slip && (
            <p className="habit">
              Next time you reach this position, play {moveIn(report.slip.before.fen, theoryMove(report.slip.book, report.side).uci).san}.
            </p>
          )}
          <p>When it comes up in a new game, the app will check whether you got it right.</p>
          <a className="button primary wide" href={next}>{next === '#' ? 'Done' : 'Next opening'}</a>
          {lesson.start && <button className="wide" onClick={() => setScreen('practice')}>Practise again</button>}
        </>
      )}
    </LessonShell>
  );
}

function Still({ position }: { position: Position }) {
  useStage({ position });
  return null;
}

function Start({ lesson: { report, fixed, repeats }, shown, onNext }: { lesson: OpeningLesson; shown: Position; onNext: () => void }) {
  const { slip, theirSlip, side } = report;
  const them = NAMES[side === 'white' ? 'black' : 'white'];
  useStage({ position: shown });
  return (
    <>
      <h1>{report.name}</h1>
      <button className="primary wide" onClick={onNext}>{slip ? 'Find a better move ›' : 'Practise what comes next ›'}</button>
      {fixed && (
        <p className="habit">You fixed one! In an earlier game you played {fixed.was} in this opening. This time you played {fixed.now}.</p>
      )}
      <p>
        {slip
          ? `On move ${moveNumber(slip.ply)} you played ${slip.after.move!.san}, which gives away ${pawns(slip.cost)}.`
          : `You made no real mistakes in the opening. Known moves lasted until move ${moveNumber(report.knownUntil)}.`}
        {repeats > 0 && ` You've played it in ${repeats} other ${repeats === 1 ? 'game' : 'games'} too, so it's worth fixing.`}
      </p>
      {theirSlip && (!slip || theirSlip.ply < slip.ply) && (
        <p>
          {them} slipped first, with {theirSlip.after.move!.san} on move {moveNumber(theirSlip.ply)}.
          {slip?.ply === theirSlip.ply + 1 && ' This was your chance to make them pay.'}
        </p>
      )}
      {/* The plan can give the answer away, so it waits until you've found the move. */}
      {!slip && <Plans name={report.name} side={side} />}
    </>
  );
}

/** What each side is trying to do in this opening. */
function Plans({ name, side }: { name: string; side: Color }) {
  const idea = ideaOf(name);
  if (!idea) return null;
  return (
    <>
      <p><strong>What you want:</strong> {idea[side]}</p>
      <p><strong>What they want:</strong> {idea[side === 'white' ? 'black' : 'white']}</p>
    </>
  );
}

interface AskProps {
  book: Book;
  before: Position;
  side: Color;
  question: string;
  hint: string;
  /** Called with the good move you found (or were shown), and whether you got it first time. */
  onSolved: (uci: string, first: boolean) => void;
  next: string;
}

/** Asks for one move and doesn't let go until you've found or seen a good one. */
function Ask({ book, before, side, question, hint, onSolved, next }: AskProps) {
  const { grade, reset } = useGrader(book, side);
  const [tried, setTried] = useState<{ uci: string; position: Position; grade?: Grade; failed?: boolean }>();
  const [misses, setMisses] = useState(0);
  const [shown, setShown] = useState(false);
  const best = theoryMove(book.find(before.fen)!, side);
  const bestMove = moveIn(before.fen, best.uci);

  async function onMove(from: string, to: string) {
    const move = new Chess(before.fen).move({ from, to, promotion: 'q' });
    const attempt = { uci: move.lan, position: toPosition(move) };
    setTried(attempt);
    try {
      const result = await grade(before, move.lan);
      setTried((current) => (current?.uci === move.lan ? { ...attempt, grade: result } : current));
      if (!result.good) setMisses((n) => n + 1);
    } catch {
      reset();
      setTried((current) => (current?.uci === move.lan ? { ...attempt, failed: true } : current));
    }
  }

  const result = tried?.grade;
  const arrows = useMemo<Arrow[]>(
    () => (shown ? [arrowFor(best.uci, 'green')] : result?.reply ? [arrowFor(result.reply, 'red')] : []),
    [shown, result],
  );
  useStage({ position: shown ? before : (tried?.position ?? before), arrows, onMove: tried || shown ? undefined : onMove });

  if (shown) {
    return (
      <>
        <button className="primary wide" onClick={() => onSolved(best.uci, false)}>{next}</button>
        <h1>The move is {bestMove.san}</h1>
        <p>{sentence(reasonsFor(before.fen, bestMove).slice(0, 3)) || 'It keeps your position healthy and your options open.'}</p>
      </>
    );
  }
  if (!tried) {
    return (
      <>
        <h1>{question}</h1>
        <p>{hint}</p>
        <button className="wide" onClick={() => setShown(true)}>Show me</button>
      </>
    );
  }
  return (
    <div className="message" aria-live="polite">
      {result?.good && <button className="primary wide" onClick={() => onSolved(tried.uci, misses === 0)}>{next}</button>}
      {(tried.failed || (result && !result.good)) && (
        <button className="primary wide" onClick={() => setTried(undefined)}>Try another move</button>
      )}
      <h1>{tried.position.move!.san}</h1>
      <p>{result?.text ?? (tried.failed ? "Stockfish couldn't check that move." : 'Checking…')}</p>
      {(tried.failed || (result && !result.good)) && <button className="wide" onClick={() => setShown(true)}>Show me</button>}
    </div>
  );
}

function Fix({ book, slip, side, onNext }: { book: Book; slip: Turn; side: Color; onNext: () => void }) {
  return (
    <Ask
      book={book}
      before={slip.before}
      side={side}
      question={`You played ${slip.after.move!.san} here. What's better?`}
      hint="Play it on the board. Think about the centre, your undeveloped pieces, and what they threaten."
      onSolved={onNext}
      next="See why ›"
    />
  );
}

/** The known move and yours, each played out. */
function Compare({ name, slip, side, replyLine, onNext, last }: { name: string; slip: Turn; side: Color; replyLine: string[]; onNext: () => void; last: boolean }) {
  const { before, book, after } = slip;
  const engine = useEngine();
  const best = theoryMove(book, side);
  const san = moveIn(before.fen, best.uci).san;
  const played = after.move!.san;
  const [line, setLine] = useState<string[]>();
  const [tab, setTab] = useState<'better' | 'played'>('better');

  useEffect(() => {
    let cancelled = false;
    const position = toPosition(moveIn(before.fen, best.uci));
    engine.get()
      .then((running) => running.evaluate(position.fen, CAREFUL))
      .then(({ line: found }) => { if (!cancelled) setLine(found); })
      // Without Stockfish we can still show the move itself.
      .catch(() => { if (!cancelled) setLine([]); });
    return () => { cancelled = true; };
  }, []);

  const why = useMemo(
    () => line && explain(before.fen, side, [best.uci, ...line], after.move!, replyLine),
    [line],
  );
  const show = (which: 'better' | 'played') => {
    setTab(which);
    playback.restart();
  };
  const share = (move?: BookMove) => (move && book.games ? move.games / book.games : 0);
  const yours = share(slip.move);
  const words = why && (tab === 'better' ? (
    <>
      <h1>Why {san} is the move to know</h1>
      <p>{sentence(why.strengths) || 'It keeps your position healthy and your options open.'}</p>
      {why.comparison.length > 0 && <p>A few moves later, compared with {played}: {why.comparison.join(', and ')}.</p>}
      {share(best) >= 0.01 && <p className="muted">{percent(share(best))} of players rated 900 to 1300 play it here.</p>}
    </>
  ) : (
    <>
      <h1>Why {played} is weaker</h1>
      {why.problems.map((problem) => <p key={problem}>{problem}</p>)}
      <p>
        {why.chosenStory.net < 0
          ? 'It lets them win something. Play it out to see how.'
          : why.problems.length ? 'Play it out to see where it leads.' : `Nothing is lost at once, but it gives away ${pawns(slip.cost)} in position. Play it out to see how.`}
      </p>
      {yours >= 0.1 && <p className="muted">You're not alone: {percent(yours)} of players at this level play it too.</p>}
    </>
  ));
  const practise = last ? 'Finish ›' : 'Practise this opening ›';
  const playback = useStory({
    main: why && (tab === 'better' ? why.betterStory : why.chosenStory),
    before,
    mine: side,
    intro: words,
    end: tab === 'better' ? { label: `Now see your move, ${played} ›`, go: () => show('played') } : { label: practise, go: onNext },
  });
  const arrows = useMemo(
    () => (playback.atStart ? [tab === 'better' ? arrowFor(best.uci, 'green') : arrowFor(slip.uci, 'red')] : []),
    [playback.atStart, tab],
  );
  useStage({ position: playback.position, arrows, onMove: playback.onTry });

  if (!why) return <p>Checking…</p>;
  return (
    <>
      <div className="toggle" role="group" aria-label="Which move to look at">
        <button aria-pressed={tab === 'better'} onClick={() => show('better')}>Known: {san}</button>
        <button aria-pressed={tab === 'played'} onClick={() => show('played')}>You: {played}</button>
      </div>
      {playback.view}
      <button className="wide" onClick={onNext}>{practise}</button>
      <Plans name={name} side={side} />
    </>
  );
}

/** How many moves of yours to practise after each reply. */
const DEPTH = 3;

interface PracticeProps {
  book: Book;
  start: Position;
  side: Color;
  onDone: (score: { right: number; asked: number }) => void;
}

/** Plays your opponent's most common replies, one after another, and asks for your answer to each. */
function Practice({ book, start, side, onDone }: PracticeProps) {
  const replies = useMemo(() => commonReplies(book.find(start.fen)!), [start]);
  // A line you got wrong comes round once more at the end.
  const [queue, setQueue] = useState(() => replies.map((reply) => ({ reply, again: false })));
  const [at, setAt] = useState(0);
  const [turn, setTurn] = useState(0);
  const [asked, setAsked] = useState<{ position: Position; share: number; lineOver?: string }>();
  const score = useRef({ right: 0, asked: 0 });
  const missed = useRef(false);
  const them = NAMES[side === 'white' ? 'black' : 'white'];
  const { reply, again } = queue[at];

  // Show the starting position for a moment, then let them move.
  useEffect(() => {
    setAsked(undefined);
    setTurn(0);
    missed.current = false;
    const timer = setTimeout(() => {
      const share = replies.find(({ uci }) => uci === reply.uci)!.share;
      answerWith(start, reply, share);
    }, 700);
    return () => clearTimeout(timer);
  }, [at]);

  function answerWith(from: Position, move: BookMove, share: number) {
    const position = toPosition(moveIn(from.fen, move.uci));
    const known = book.find(position.fen);
    if (known?.moves.length) setAsked({ position, share });
    else setAsked({ position, share, lineOver: 'That is as far as the known moves go.' });
  }

  function nextLine() {
    const more = missed.current && !again ? [...queue, { reply, again: true }] : queue;
    setQueue(more);
    if (at + 1 < more.length) setAt(at + 1);
    else onDone(score.current);
  }

  function onSolved(uci: string, first: boolean) {
    if (!again) {
      score.current.asked++;
      if (first) score.current.right++;
    }
    if (!first) missed.current = true;
    const position = toPosition(moveIn(asked!.position.fen, uci));
    const found = book.find(position.fen);
    const [common] = found ? commonReplies(found, 0, 1) : [];
    if (turn + 1 >= DEPTH || !common) return nextLine();
    setTurn(turn + 1);
    answerWith(position, common, common.share);
  }

  if (!asked) {
    return (
      <>
        <Still position={start} />
        <h1>{at === 0 ? "Let's see what they might play" : again ? 'Once more, this one' : 'Now they try something else'}</h1>
        <p className="muted">Line {at + 1} of {queue.length}</p>
      </>
    );
  }
  const san = asked.position.move!.san;
  if (asked.lineOver) {
    return (
      <>
        <Still position={asked.position} />
        <h1>{them} plays {san}</h1>
        <p>{asked.lineOver}</p>
        <button className="primary wide" onClick={nextLine}>Next ›</button>
      </>
    );
  }
  return (
    <>
      <Ask
        key={`${at} ${turn}`}
        book={book}
        before={asked.position}
        side={side}
        question={`${them} plays ${san}. What do you play?`}
        hint={
          turn === 0
            ? `${percent(asked.share)} of players at your level play this here.`
            : `It's their most common reply here, ${percent(asked.share)} of the time.`
        }
        onSolved={onSolved}
        next="Next ›"
      />
      <p className="muted small">Line {at + 1} of {queue.length}, your move {turn + 1}</p>
    </>
  );
}
