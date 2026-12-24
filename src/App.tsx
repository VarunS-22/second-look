import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { GameView } from './GameView';
import { FinishView } from './FinishView';
import { HighlightView } from './HighlightView';
import { OpeningView } from './OpeningView';
import { OpeningsPanel } from './OpeningsPanel';
import { HighlightsPanel } from './HighlightsPanel';
import { KeyMomentsPanel } from './KeyMoments';
import { MomentView } from './MomentView';
import { highlightKey } from './highlights';
import { mergeGames, other, playerName, resultFor, sideOf } from './game';
import { gamesSince, momentKey, sessionGames } from './lesson';
import type { Answer, Lesson, Session } from './lesson';
import { LichessError, fetchGames } from './lichess';
import type { LichessGame } from './lichess';
import * as storage from './storage';
import { useHighlights } from './useHighlights';
import { useMoments } from './useMoments';
import { useOpenings } from './useOpenings';

const PAGE = 20;
const SOURCE = 'https://github.com/VarunS-22/second-look';
const RESULT_LETTER = { win: 'W', loss: 'L', draw: 'D' };
const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** The screen lives in the address (#moment/2), so the phone's back button works. */
function useHash(): string {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('hashchange', onChange);
      return () => window.removeEventListener('hashchange', onChange);
    },
    () => window.location.hash,
  );
}

export function App() {
  const [saved] = useState(storage.load);
  const [username, setUsername] = useState(saved?.username ?? '');
  const [games, setGames] = useState<LichessGame[]>(saved?.games ?? []);
  const [selectedId, setSelectedId] = useState(saved?.games[0]?.id);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasOlder, setHasOlder] = useState(true);
  const [session, setSession] = useState<Session | null>(storage.loadSession);
  const request = useRef<AbortController>(null);

  async function importGames(name: string, known: LichessGame[], older = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const until = older ? known.at(-1)!.createdAt - 1 : undefined;
      const fetched = await fetchGames(name, { max: PAGE, until, signal: controller.signal });
      if (controller.signal.aborted) return;
      const playable = fetched.filter((game) => game.moves);
      // A full page of only new games may leave a gap before the saved ones, so start fresh.
      const gap = !older && fetched.length === PAGE && !playable.some((g) => known.some((k) => k.id === g.id));
      const merged = mergeGames(gap ? [] : known, playable);
      if (older || gap || known.length === 0) setHasOlder(fetched.length === PAGE);
      if (merged.length === 0) {
        setError(`${name} has no standard games on Lichess yet.`);
        return;
      }
      // Use the player's own capitalisation, however it was typed.
      const properName = playerName(merged[0].players[sideOf(merged[0], name)]);
      setUsername(properName);
      setGames(merged);
      setSelectedId((id) => (merged.some((game) => game.id === id) ? id : merged[0].id));
      storage.save({ username: properName, games: merged });
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError(problem instanceof LichessError ? problem.message : 'Something went wrong reading those games.');
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }

  // Returning players see saved games at once while new ones load.
  useEffect(() => {
    if (saved) void importGames(saved.username, saved.games);
    return () => request.current?.abort();
  }, []);

  function changePlayer() {
    request.current?.abort();
    storage.clear();
    coach.forget();
    good.forget();
    setSession(null);
    window.location.hash = '';
    setUsername('');
    setGames([]);
    setSelectedId(undefined);
    setLoading(false);
    setError('');
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('username')).trim();
    if (name) void importGames(name, []);
  }

  const lessonGames = useMemo(() => sessionGames(games, session), [games, session?.gameIds.join()]);
  const lessonIds = lessonGames.map((game) => game.id);
  // Once you've played enough new games, the finished session no longer applies.
  const current = session && lessonIds.every((id) => session.gameIds.includes(id)) ? session : null;
  const coach = useMoments(lessonGames, username);
  const good = useHighlights(lessonGames, username, coach.evaluations, coach.ready);
  const openings = useOpenings(lessonGames, games, username, coach.evaluations, coach.ready);
  const hash = useHash();
  const [, momentNumber, learning] = /^#moment\/(\d+)(?:\/(learn|pieces))?$/.exec(hash) ?? [];
  const momentIndex = Number(momentNumber) - 1;

  function updateSession(change: (session: Session) => Session) {
    const next = change(current ?? { gameIds: lessonIds, lastGameAt: lessonGames[0].createdAt, answers: {} });
    setSession(next);
    storage.saveSession(next);
  }
  const saveAnswer = (key: string, answer: Answer) =>
    updateSession((s) => ({ ...s, answers: { ...s.answers, [key]: answer } }));
  const saveIdea = (key: string, seen: boolean) =>
    updateSession((s) => ({ ...s, ideas: { ...s.ideas, [key]: seen } }));
  const savePractice = (gameId: string, score: string) =>
    updateSession((s) => ({ ...s, openings: { ...s.openings, [gameId]: score } }));
  const saveFocus = (focus: Lesson) => updateSession((s) => ({ ...s, focus }));

  const selected = games.find((game) => game.id === selectedId);

  if (!selected) {
    return (
      <main className="welcome">
        <p className="brand">Second Look</p>
        <h1>Your own games are the best chess lessons.</h1>
        <p className="lead">Enter your Lichess username to bring in your latest games. No password needed.</p>
        <form onSubmit={onSubmit}>
          <label htmlFor="username">Lichess username</label>
          <div className="field">
            <input id="username" name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required />
            <button className="primary" disabled={loading}>{loading ? 'Importing…' : 'Import games'}</button>
          </div>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="muted small">
          Your games are saved in this browser only. <a href={SOURCE}>Source code</a>
        </p>
      </main>
    );
  }

  const moment = coach.moments[momentIndex];
  if (moment) {
    return (
      <MomentView
        key={momentKey(moment)}
        moments={coach.moments}
        index={momentIndex}
        games={lessonGames}
        learning={learning as 'learn' | 'pieces' | undefined}
        answers={current?.answers ?? {}}
        onAnswer={(answer) => saveAnswer(momentKey(moment), answer)}
      />
    );
  }
  if (hash === '#finish' && coach.moments.length) {
    return <FinishView moments={coach.moments} answers={current?.answers ?? {}} onFocus={saveFocus} goodMoves={good.highlights.length} />;
  }
  const openingIndex = Number(/^#opening\/(\d+)$/.exec(hash)?.[1]) - 1;
  const opening = openings.lessons[openingIndex];
  if (opening && openings.book) {
    return (
      <OpeningView
        key={opening.report.gameId}
        book={openings.book}
        lessons={openings.lessons}
        index={openingIndex}
        games={lessonGames}
        evaluations={coach.evaluations}
        onPractised={(score) => savePractice(opening.report.gameId, score)}
      />
    );
  }
  const goodIndex = Number(/^#good\/(\d+)$/.exec(hash)?.[1]) - 1;
  const highlight = good.highlights[goodIndex];
  if (highlight) {
    return (
      <HighlightView
        key={highlightKey(highlight)}
        highlights={good.highlights}
        index={goodIndex}
        games={lessonGames}
        seen={current?.ideas?.[highlightKey(highlight)]}
        onAnswer={(right) => saveIdea(highlightKey(highlight), right)}
      />
    );
  }

  return (
    <div className="app">
      <header>
        <span className="brand">Second Look</span>
        <span className="muted">{username}</span>
        <button onClick={() => importGames(username, games)} disabled={loading}>
          {loading ? 'Checking…' : 'Check for new games'}
        </button>
        <button onClick={changePlayer}>Change player</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <KeyMomentsPanel
        state={coach}
        games={lessonGames}
        session={current}
        newGames={current ? gamesSince(games, current).length : 0}
      />
      {coach.ready && <HighlightsPanel state={good} games={lessonGames} ideas={current?.ideas ?? {}} />}
      {coach.ready && <OpeningsPanel state={openings} games={lessonGames} practised={current?.openings ?? {}} />}
      <main className="layout">
        <nav aria-label="Your games">
          <h2>Your games</h2>
          <ul>
            {games.map((game) => {
              const side = sideOf(game, username);
              const result = resultFor(game, side);
              return (
                <li key={game.id}>
                  <button
                    className="game-row"
                    aria-current={game.id === selectedId || undefined}
                    onClick={() => setSelectedId(game.id)}
                  >
                    <span className={`result ${result}`} title={result}>{RESULT_LETTER[result]}</span>
                    <span className="game-text">
                      <span>{playerName(game.players[other(side)])}</span>
                      <small>{game.opening?.name ?? 'Unknown opening'}</small>
                    </span>
                    <small>{dateFormat.format(game.createdAt)}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {hasOlder && (
            <button className="older" onClick={() => importGames(username, games, true)} disabled={loading}>
              Load older games
            </button>
          )}
        </nav>
        <GameView key={selected.id} game={selected} username={username} />
      </main>
      <footer className="muted small">
        Free and open source. <a href={SOURCE}>See how it's built</a>
      </footer>
    </div>
  );
}
