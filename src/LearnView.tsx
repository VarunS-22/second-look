import { useMemo, useState } from 'react';
import type { Label } from './Board';
import { NAME, activity, reach, winnable } from './explain';
import type { Activity } from './explain';
import type { Position } from './game';
import { LESSONS, judge, legalMoves, play } from './lesson';
import type { Lesson } from './lesson';
import type { Moment } from './moments';
import { useStage } from './stage';
import { useEngine } from './useEngine';

const HOW: Record<Exclude<Lesson, 'plan'>, string[]> = {
  replies: [
    'Picture your move already made on the board.',
    'Is the piece you moved safe there? Count what attacks it and what protects it.',
    'What did that piece protect before it moved? Is that still safe?',
    'Can they give check? A check forces you to respond, so something else may fall.',
  ],
  chances: [
    'Checks first. They must be answered, so they limit what your opponent can do.',
    'Then captures. For each one ask: what do I take, and can they take back?',
    "If they can't take back, it's free. If they can, compare what each side loses: pawn 1, knight 3, bishop 3, rook 5, queen 9.",
    'Then threats: could you attack something they would have to save?',
    "Don't stop at the first good move. Look at them all, then pick.",
  ],
};

const ADVICE: Record<string, string> = {
  n: 'Knights are strongest near the centre, where they reach up to 8 squares. On the edge they reach 4 at most.',
  b: 'Bishops need long open diagonals. If your own pawns block one, move it to another diagonal or move a pawn.',
  r: 'Rooks need open files, which are columns with no pawns in the way. Castling helps bring them out.',
};

/** Teaches how to use a habit, with your own position as the example. */
export function LearnView({ lesson, moment, back }: { lesson: Lesson; moment: Moment; back: string }) {
  return lesson === 'plan' ? <LeastActive moment={moment} back={back} /> : <Steps lesson={lesson} moment={moment} back={back} />;
}

function Steps({ lesson, moment, back }: { lesson: Exclude<Lesson, 'plan'>; moment: Moment; back: string }) {
  useStage({ position: moment.before });
  return (
    <>
      <h1>{LESSONS[lesson].title}</h1>
      <ol className="steps">{HOW[lesson].map((step) => <li key={step}>{step}</li>)}</ol>
      <p>Try it on the position above before you go back.</p>
      <a className="button primary wide" href={back}>Back to the lesson</a>
    </>
  );
}

type Improvement = { position: Position; squares: number } | 'searching' | 'none' | 'failed';

/** Knights do little on the edge, so never suggest one as an improvement. */
const onEdge = (square: string) => /[ah]|[18]/.test(square);

/** Find the piece doing the least, then see what "improving" it looks like. */
function LeastActive({ moment, back }: { moment: Moment; back: string }) {
  const { fen } = moment.before;
  const engine = useEngine();
  const pieces = useMemo(() => activity(fen, moment.side), [moment]);
  const [picked, setPicked] = useState<Activity>();
  const [shown, setShown] = useState(false);
  const [message, setMessage] = useState('');
  const [improvement, setImprovement] = useState<Improvement>();
  const laziest = pieces[0];

  const labels = useMemo<Label[]>(
    () =>
      picked && !(improvement && typeof improvement === 'object')
        ? pieces.map(({ square, squares }) => ({
            square,
            text: String(squares),
            colour: square === laziest.square ? '#b3412f' : '#2f6b4f',
          }))
        : [],
    [picked, improvement],
  );

  function onSelect(square: string) {
    const piece = pieces.find((candidate) => candidate.square === square);
    if (piece) setPicked(piece);
    else setMessage('Pick one of the pieces listed below.');
  }

  useStage({
    position: improvement && typeof improvement === 'object' ? improvement.position : moment.before,
    labels,
    onSelect: picked ? undefined : onSelect,
  });

  /** Looks for a square where the piece does more, then makes sure Stockfish agrees it's sound. */
  async function improve() {
    setImprovement('searching');
    const them = moment.side === 'white' ? 'b' : 'w';
    const options = (legalMoves(fen).get(laziest.square) ?? [])
      .map((to) => ({ position: play(fen, laziest.square, to)!, squares: 0, to }))
      .map((option) => ({ ...option, squares: reach(option.position.fen, option.to).length }))
      .filter(({ squares, to }) => squares > laziest.squares && !(laziest.piece === 'n' && onEdge(to)))
      .filter(({ position, to }) => !winnable(position.fen, them).has(to as never))
      .sort((a, b) => b.squares - a.squares)
      .slice(0, 3);
    try {
      for (const option of options) {
        if ((await judge(moment, option.position, engine.get)).good) return setImprovement(option);
      }
    } catch {
      engine.reset();
      return setImprovement('failed');
    }
    setImprovement('none');
  }

  if (!laziest) {
    return (
      <>
        <h1>{LESSONS.plan.title}</h1>
        <p>You have no knights, bishops or rooks left here, so bring your king towards the centre and push your pawns.</p>
        <a className="button primary wide" href={back}>Back to the lesson</a>
      </>
    );
  }

  const name = `${NAME[laziest.piece]} on ${laziest.square}`;
  const right = picked && picked.squares === laziest.squares;
  return (
    <>
      <h1>{picked ? `Your ${name} is doing the least` : 'Which of your pieces is doing the least?'}</h1>
      {!picked ? (
        <>
          <p>A piece is only useful if it can go places. Count the squares each one can move to, then tap the one with the fewest.</p>
          <p className="muted" aria-live="polite">
            {message || `Choose from: ${[...pieces].sort((a, b) => a.square.localeCompare(b.square)).map((p) => `${NAME[p.piece]} ${p.square}`).join(', ')}.`}
          </p>
          <button className="wide" onClick={() => { setShown(true); setPicked(laziest); }}>Show me</button>
        </>
      ) : (
        <>
          <p aria-live="polite">
            {!shown && (right ? 'Yes. ' : `Not quite: your ${NAME[picked.piece]} on ${picked.square} reaches ${picked.squares}. `)}
            {laziest.squares === 0
              ? `The ${NAME[laziest.piece]} can't move at all. `
              : `The ${NAME[laziest.piece]} can only move to ${laziest.squares} ${laziest.squares === 1 ? 'square' : 'squares'}. `}
            The numbers show how many each piece reaches.
          </p>
          <p><strong>Improving it</strong> means moving it somewhere it does more. {ADVICE[laziest.piece]}</p>
          {!improvement && <button className="wide" onClick={improve}>Show me a better square</button>}
          {improvement === 'searching' && <p>Looking for a safe square…</p>}
          {improvement === 'none' && (
            <p>
              I couldn't find a clearly better square it can safely reach in one move. That's common: it may take two moves, or a pawn
              may need to move first. Stockfish preferred {moment.better.san} here.
            </p>
          )}
          {improvement === 'failed' && (
            <>
              <p>Stockfish couldn't check that.</p>
              <button className="wide" onClick={improve}>Try again</button>
            </>
          )}
          {improvement && typeof improvement === 'object' && (
            <p>
              <strong>{improvement.position.move!.san}</strong> takes it from {laziest.squares} squares to {improvement.squares}, and Stockfish agrees it's a good move here.
            </p>
          )}
          <a className="button primary wide" href={back}>Back to the lesson</a>
        </>
      )}
    </>
  );
}
