import { useEffect } from 'react';
import { LESSONS, SESSION_GAMES, momentKey, pickFocus } from './lesson';
import type { Answer, Lesson } from './lesson';
import type { Moment } from './moments';

interface Props {
  moments: Moment[];
  answers: Record<string, Answer>;
  onFocus: (focus: Lesson) => void;
  /** How many good moves are waiting to be looked at. */
  goodMoves: number;
}

/** The end of a session: one habit to carry into your next games. */
export function FinishView({ moments, answers, onFocus, goodMoves }: Props) {
  const focus = pickFocus(moments);
  const done = moments.map((moment) => answers[momentKey(moment)]).filter((answer) => answer?.step === 'review');
  const found = done.reduce((sum, answer) => sum + answer.found.length, 0);
  const total = done.reduce((sum, answer) => sum + answer.total, 0);
  const solved = done.filter((answer) => answer.solved).length;

  useEffect(() => {
    window.scrollTo(0, 0);
    onFocus(focus);
  }, []);

  return (
    <main className="moment">
      <p className="muted">Lesson finished</p>
      <h1>Your focus for the next {SESSION_GAMES} games: {LESSONS[focus].title.replace(/^W/, 'w')}</h1>
      <p className="habit">{LESSONS[focus].habit}</p>
      <p>It covers the mistakes that cost you most in these games. Say it to yourself before each move.</p>
      <ul className="steps">
        {total > 0 && <li>You found {found} of {total} checks and captures.</li>}
        <li>You found a strong move first time in {solved} of {done.length} moments.</li>
      </ul>
      {goodMoves > 0 && (
        <a className="button primary wide" href="#good/1">
          Now see {goodMoves === 1 ? 'a move' : `${goodMoves} moves`} you got right
        </a>
      )}
      <a className={goodMoves ? 'button wide' : 'button primary wide'} href="#">Done</a>
    </main>
  );
}
