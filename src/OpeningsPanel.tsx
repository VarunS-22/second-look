import type { LichessGame } from './lichess';
import { opponentOf } from './KeyMoments';
import type { useOpenings } from './useOpenings';

interface Props {
  state: ReturnType<typeof useOpenings>;
  games: LichessGame[];
  /** Openings practised in this session, by game. */
  practised: Record<string, string>;
}

const moveNumber = (ply: number) => Math.ceil(ply / 2);

/** How each opening went, on the home screen. */
export function OpeningsPanel({ state: { book, failed, lessons, retry }, games, practised }: Props) {
  return (
    <section className="panel">
      <h2>Your openings in these games</h2>
      {failed && (
        <>
          <p className="error" role="alert">Couldn't load the opening data.</p>
          <button onClick={retry}>Try again</button>
        </>
      )}
      {!failed && !book && <p className="muted">Loading the opening data…</p>}
      {book && (
        <ol className="moment-list">
          {lessons.map(({ report, fixed }, i) => (
            <li key={report.gameId}>
              <a href={`#opening/${i + 1}`}>
                <strong>{report.name}</strong>
                <small>
                  against {opponentOf(report, games)} ·{' '}
                  {fixed && 'you fixed an old mistake'}
                  {fixed && report.slip && ', and '}
                  {report.slip && `move ${moveNumber(report.slip.ply)} could be better`}
                  {!fixed && !report.slip && 'no mistakes in the opening'}
                  {practised[report.gameId] && ` · practised, ${practised[report.gameId]}`}
                </small>
              </a>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
