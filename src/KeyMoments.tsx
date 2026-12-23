import { useEffect, useMemo, useState } from 'react';
import { Board } from './Board';
import type { Arrow } from './Board';
import { other, playerName } from './game';
import type { LichessGame } from './lichess';
import { outcome } from './moments';
import type { Moment } from './moments';
import type { useMoments } from './useMoments';

const opponentOf = (moment: Moment, games: LichessGame[]) =>
  playerName(games.find((game) => game.id === moment.gameId)!.players[other(moment.side)]);

interface PanelProps {
  state: ReturnType<typeof useMoments>;
  games: LichessGame[];
}

/** The summary at the top of the home screen. */
export function KeyMomentsPanel({ state, games }: PanelProps) {
  const { ready, status, error, seconds, moments, retry } = state;
  const which = games.length === 1 ? 'your latest game' : `your last ${games.length} games`;

  if (error) {
    return (
      <section className="panel">
        <h2>Key moments</h2>
        <p className="error" role="alert">{error}</p>
        <button onClick={retry}>Try again</button>
      </section>
    );
  }
  if (!ready) {
    return (
      <section className="panel">
        <h2>Looking for key moments in {which}…</h2>
        <progress value={status.game && (status.game - 1 + status.fraction) / games.length} aria-label="Checking games" />
        <p>
          {status.game
            ? `Checking game ${status.game} of ${games.length}: ${Math.round(status.fraction * 100)}%`
            : 'Loading Stockfish (2 MB)…'}
        </p>
        <p className="muted small">Keep this page open and your screen on. If you leave, it picks up where it stopped.</p>
      </section>
    );
  }
  if (!moments.length) {
    return (
      <section className="panel">
        <h2>No big mistakes in {which}</h2>
        <p className="muted">Nothing you played cost you much. Play two more and check again.</p>
      </section>
    );
  }
  return (
    <section className="panel">
      <h2>{moments.length === 1 ? 'The moment' : `The ${moments.length} moments`} that mattered most in {which}</h2>
      <ol className="moment-list">
        {moments.map((moment, i) => (
          <li key={`${moment.gameId}-${moment.ply}`}>
            <a href={`#moment/${i + 1}`}>
              <strong>Move {moment.moveNumber}: you played {moment.after.move!.san}</strong>
              <small>against {opponentOf(moment, games)}</small>
            </a>
          </li>
        ))}
      </ol>
      <a className="button primary" href="#moment/1">Start with the biggest</a>
      {seconds !== undefined && <p className="muted small">Checked in {seconds} seconds on this device.</p>}
    </section>
  );
}

interface ViewProps {
  moments: Moment[];
  index: number;
  games: LichessGame[];
}

/** One moment, full screen. The answer stays hidden until you ask for it. */
export function MomentView({ moments, index, games }: ViewProps) {
  const moment = moments[index];
  const { better, reply, side } = moment;
  const played = moment.after.move!;
  const [revealed, setRevealed] = useState(false);
  const [showing, setShowing] = useState<'played' | 'better'>('played');
  const colour = side === 'white' ? 'White' : 'Black';
  const them = side === 'white' ? 'Black' : 'White';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const arrows = useMemo<Arrow[]>(() => {
    if (showing === 'better') return [{ from: better.from, to: better.to, colour: 'green' }];
    if (revealed && reply) return [{ from: reply.from, to: reply.to, colour: 'red' }];
    return revealed ? [] : [{ from: played.from, to: played.to, colour: 'red' }];
  }, [showing, revealed, moment]);

  const position = revealed && showing === 'played' ? moment.after : moment.before;
  const replyOutcome = reply && outcome(reply);
  const betterOutcome = outcome(better);

  return (
    <main className="moment">
      <nav aria-label="Moments">
        <a href="#">‹ Home</a>
        <span className="muted">{index + 1} of {moments.length}</span>
      </nav>
      <p className="muted">
        Move {moment.moveNumber} against {opponentOf(moment, games)}. You are {colour}.
      </p>
      <Board position={position} orientation={side} arrows={arrows} />

      {!revealed ? (
        <>
          <h1>You played {played.san}. What did you miss?</h1>
          <ol className="steps">
            <li>Find every <strong>check</strong>, <strong>capture</strong> and <strong>threat</strong> you had.</li>
            <li>Then picture {played.san} on the board. What checks and captures does {them} have?</li>
          </ol>
          <button className="primary wide" onClick={() => setRevealed(true)}>Show me</button>
        </>
      ) : (
        <>
          <div className="toggle" role="group" aria-label="Show on the board">
            <button aria-pressed={showing === 'played'} onClick={() => setShowing('played')}>After {played.san}</button>
            <button aria-pressed={showing === 'better'} onClick={() => setShowing('better')}>Better: {better.san}</button>
          </div>
          {showing === 'played' ? (
            <p>
              {reply ? (
                <>
                  {them}'s best answer is <strong>{reply.san}</strong>
                  {replyOutcome && <>, which {replyOutcome}</>}.{' '}
                  {moment.replyFound ? 'Your opponent found it.' : "Your opponent didn't play it."}
                </>
              ) : (
                <>This ended the game.</>
              )}
            </p>
          ) : (
            <p>
              <strong>{better.san}</strong> was the strongest move here. It{' '}
              {betterOutcome || `keeps your winning chances at about ${Math.round(moment.chanceBefore)}%`}.
            </p>
          )}
          <p className="chance">
            Your winning chances: <strong>{Math.round(moment.chanceBefore)}%</strong> before {played.san},{' '}
            <strong>{Math.round(moment.chanceAfter)}%</strong> after.
          </p>
          {index + 1 < moments.length ? (
            <a className="button primary wide" href={`#moment/${index + 2}`}>Next moment</a>
          ) : (
            <a className="button primary wide" href="#">Finish</a>
          )}
        </>
      )}
    </main>
  );
}
