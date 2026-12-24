import { other, playerName } from './game';
import { LESSONS, SESSION_GAMES, momentKey } from './lesson';
import type { Session } from './lesson';
import type { LichessGame } from './lichess';
import type { Moment } from './moments';
import type { useMoments } from './useMoments';

export const opponentOf = (moment: Pick<Moment, 'gameId' | 'side'>, games: LichessGame[]) =>
  playerName(games.find((game) => game.id === moment.gameId)!.players[other(moment.side)]);

interface PanelProps {
  state: ReturnType<typeof useMoments>;
  games: LichessGame[];
  session: Session | null;
  /** Games played since this session's games. */
  newGames: number;
}

/** The summary at the top of the home screen. */
export function KeyMomentsPanel({ state, games, session, newGames }: PanelProps) {
  const { ready, status, error, seconds, moments, retry } = state;
  const which = newGames
    ? "your last lesson's games"
    : games.length === 1 ? 'your latest game' : `your last ${games.length} games`;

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
  const isDone = (moment: Moment) => session?.answers[momentKey(moment)]?.step === 'review';
  const next = moments.findIndex((moment) => !isDone(moment));
  const started = moments.some((moment) => session?.answers[momentKey(moment)]);

  return (
    <>
      {session?.focus && (
        <section className="panel focus">
          <h2>Your focus for the next {SESSION_GAMES} games</h2>
          <p className="habit">{LESSONS[session.focus].habit}</p>
          <p className="muted">
            {newGames === 0
              ? `Play ${SESSION_GAMES} games on Lichess, then come back for your next lesson.`
              : `${newGames} of ${SESSION_GAMES} games played.`}
          </p>
        </section>
      )}
      <section className="panel">
        <h2>
          {moments.length === 1 ? 'The moment' : `The ${moments.length} moments`} that mattered most in {which}
        </h2>
        <ol className="moment-list">
          {moments.map((moment, i) => (
            <li key={momentKey(moment)}>
              <a href={`#moment/${i + 1}`}>
                <strong>Move {moment.moveNumber}: you played {moment.after.move!.san}</strong>
                <small>against {opponentOf(moment, games)}{isDone(moment) && ' · done'}</small>
              </a>
            </li>
          ))}
        </ol>
        {next !== -1 ? (
          <a className="button primary wide" href={`#moment/${next + 1}`}>
            {started ? `Continue with moment ${next + 1}` : 'Start the lesson'}
          </a>
        ) : (
          !session?.focus && <a className="button primary wide" href="#finish">See your focus</a>
        )}
        {seconds !== undefined && <p className="muted small">Checked in {seconds} seconds on this device.</p>}
      </section>
    </>
  );
}
