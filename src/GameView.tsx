import { useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './Board';
import { endingOf, formatClock, other, playerName, replay, resultFor, sideOf } from './game';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';

function PlayerBar({ game, color, position }: { game: LichessGame; color: Color; position: Position }) {
  const player = game.players[color];
  const clock = position.clock[color];
  return (
    <div className="player">
      <span className={`disc ${color}`} aria-label={color} role="img" />
      <strong>{playerName(player)}</strong>
      {player.rating && <span className="muted">{player.rating}</span>}
      {clock !== undefined && (
        <span className={position.turn === color ? 'clock active' : 'clock'}>{formatClock(clock)}</span>
      )}
    </div>
  );
}

const RESULT_TEXT = { win: 'You won', loss: 'You lost', draw: 'Draw' };

export function GameView({ game, username }: { game: LichessGame; username: string }) {
  const side = sideOf(game, username);
  const positions = useMemo(() => replay(game), [game]);
  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const moveList = useRef<HTMLOListElement>(null);
  const last = positions.length - 1;
  const position = positions[ply];
  const bottom = flipped ? other(side) : side;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1));
      else if (event.key === 'ArrowRight') setPly((p) => Math.min(last, p + 1));
      else if (event.key === 'Home') setPly(0);
      else if (event.key === 'End') setPly(last);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]);

  // Keep the current move visible by scrolling the list only, never the page.
  useEffect(() => {
    const list = moveList.current;
    if (!list) return;
    const current = list.querySelector<HTMLElement>('[aria-current]');
    if (!current) {
      list.scrollTop = 0;
      return;
    }
    const top = current.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    list.scrollTop = top - list.clientHeight / 2;
  }, [ply]);

  const moveButton = (index: number) => {
    const move = positions[index]?.move;
    if (!move) return <span />;
    return (
      <button className="move" aria-current={index === ply || undefined} onClick={() => setPly(index)}>
        {move.san}
        {move.secondsSpent !== undefined && <small>{Math.round(move.secondsSpent)}s</small>}
      </button>
    );
  };

  return (
    <section className="game" aria-label="Game">
      <div className="board-column">
        <PlayerBar game={game} color={other(bottom)} position={position} />
        <Board position={position} orientation={bottom} />
        <PlayerBar game={game} color={bottom} position={position} />
        <div className="controls">
          <button onClick={() => setPly(0)} disabled={ply === 0} aria-label="First position">«</button>
          <button onClick={() => setPly(ply - 1)} disabled={ply === 0} aria-label="Previous move">‹</button>
          <button onClick={() => setPly(ply + 1)} disabled={ply === last} aria-label="Next move">›</button>
          <button onClick={() => setPly(last)} disabled={ply === last} aria-label="Last position">»</button>
          <button onClick={() => setFlipped(!flipped)}>Flip board</button>
        </div>
      </div>
      <div className="details">
        <h2>{game.opening?.name ?? 'Unknown opening'}</h2>
        <p className="muted">
          {RESULT_TEXT[resultFor(game, side)]} · {endingOf(game)} ·{' '}
          <a href={`https://lichess.org/${game.id}/${side}`} target="_blank" rel="noreferrer">
            Open on Lichess
          </a>
        </p>
        <ol className="moves" ref={moveList}>
          {Array.from({ length: Math.ceil(last / 2) }, (_, i) => (
            <li key={i}>
              <span className="number">{i + 1}</span>
              {moveButton(i * 2 + 1)}
              {moveButton(i * 2 + 2)}
            </li>
          ))}
        </ol>
        <p className="hint muted">Use the ← and → keys to step through. The small numbers show seconds spent.</p>
      </div>
    </section>
  );
}
