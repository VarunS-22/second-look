import { highlightKey } from './highlights';
import { opponentOf } from './KeyMoments';
import type { LichessGame } from './lichess';
import type { useHighlights } from './useHighlights';

interface Props {
  state: ReturnType<typeof useHighlights>;
  games: LichessGame[];
  /** The good moves you've already looked at. */
  ideas: Record<string, boolean>;
}

/** The good moves on the home screen. It doesn't give the idea away. */
export function HighlightsPanel({ state: { ready, failed, highlights, retry }, games, ideas }: Props) {
  if (failed) {
    return (
      <section className="panel">
        <h2>Moves you got right</h2>
        <p className="error" role="alert">Stockfish stopped before it could compare your best moves.</p>
        <button onClick={retry}>Try again</button>
      </section>
    );
  }
  if (!ready) {
    return (
      <section className="panel">
        <h2>Moves you got right</h2>
        <p className="muted">Looking for good moves that mattered… You can start the lesson while this runs.</p>
      </section>
    );
  }
  if (!highlights.length) {
    return (
      <section className="panel">
        <h2>Moves you got right</h2>
        <p className="muted">No single move stood out this time. Your good moves usually had a good alternative.</p>
      </section>
    );
  }
  return (
    <section className="panel">
      <h2>{highlights.length === 1 ? 'A move' : `${highlights.length} moves`} you got right, and why it mattered</h2>
      <ol className="moment-list">
        {highlights.map((highlight, i) => (
          <li key={highlightKey(highlight)}>
            <a href={`#good/${i + 1}`}>
              <strong>Move {highlight.moveNumber}: you played {highlight.after.move!.san}</strong>
              <small>against {opponentOf(highlight, games)}{highlightKey(highlight) in ideas && ' · done'}</small>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
