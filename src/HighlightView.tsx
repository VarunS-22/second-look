import { Chess } from 'chess.js';
import { useMemo, useState } from 'react';
import type { Arrow } from './Board';
import { reasonsFor, sentence } from './explain';
import { THEMES, ideasToChooseFrom } from './highlights';
import type { Highlight, Theme } from './highlights';
import { opponentOf } from './KeyMoments';
import { LessonShell } from './LessonShell';
import type { LichessGame } from './lichess';
import { useStage } from './stage';
import { useStory } from './useStory';

interface Props {
  highlights: Highlight[];
  index: number;
  games: LichessGame[];
  /** Whether you saw the idea last time, or nothing if you haven't looked yet. */
  seen?: boolean;
  onAnswer: (right: boolean) => void;
}

/** A good move of yours: first guess the idea, then see it explained. */
export function HighlightView({ highlights, index, games, seen, onAnswer }: Props) {
  const highlight = highlights[index];
  const [answered, setAnswered] = useState(seen !== undefined);
  const [picked, setPicked] = useState<Theme>();
  const next = index + 1 < highlights.length ? `#good/${index + 2}` : '#';

  function answer(theme?: Theme) {
    setPicked(theme);
    setAnswered(true);
    onAnswer(!!theme && highlight.themes.includes(theme));
  }

  return (
    <LessonShell
      start={highlight.before}
      side={highlight.side}
      screen={String(answered)}
      back={{ href: '#', label: 'Home' }}
      place={
        <>
          Good move {index + 1} of {highlights.length}
          <br />
          Move {highlight.moveNumber} vs {opponentOf(highlight, games)}, you're {highlight.side === 'white' ? 'White' : 'Black'}
        </>
      }
    >
      {answered ? (
        <Explain highlight={highlight} picked={picked} next={next} />
      ) : (
        <Guess highlight={highlight} onAnswer={answer} />
      )}
    </LessonShell>
  );
}

const useMoveArrow = ({ after }: Highlight, visible = true) =>
  useMemo<Arrow[]>(
    () => (visible ? [{ from: after.move!.from, to: after.move!.to, colour: 'green' }] : []),
    [after, visible],
  );

function Guess({ highlight, onAnswer }: { highlight: Highlight; onAnswer: (theme?: Theme) => void }) {
  useStage({ position: highlight.before, arrows: useMoveArrow(highlight) });
  return (
    <>
      <h1>You played {highlight.after.move!.san} here, and it mattered. What was the point?</h1>
      {ideasToChooseFrom(highlight).map((theme) => (
        <button key={theme} className="wide" onClick={() => onAnswer(theme)}>{THEMES[theme].label}</button>
      ))}
      <button onClick={() => onAnswer()}>I'm not sure</button>
    </>
  );
}

type Tab = 'idea' | 'game' | 'other';

function Explain({ highlight, picked, next }: { highlight: Highlight; picked?: Theme; next: string }) {
  const { before, after, side, themes, chance, otherChance, other, payoff } = highlight;
  const [tab, setTab] = useState<Tab>('idea');
  const san = after.move!.san;
  const main = THEMES[themes[0]];
  const reasons = useMemo(() => {
    const move = new Chess(before.fen).move(san);
    const all = reasonsFor(before.fen, move);
    // Say the main point first. What it also rescues can wait, unless that was the point.
    const rescues = (reason: string) => /^(protects|gets your \w+ out)/.test(reason);
    const defends = themes[0] === 'protect' || themes[0] === 'escape';
    const ordered = defends ? all : [...all.filter((r) => !rescues(r)), ...all.filter(rescues)];
    return sentence(ordered.slice(0, 3));
  }, [highlight]);
  const show = (which: Tab) => {
    setTab(which);
    playback.restart();
  };

  const words = {
    idea: (
      <>
        <h1>{main.title}</h1>
        <p>
          {picked && (themes.includes(picked) ? <strong>Yes. </strong> : <strong>Not quite. </strong>)}
          {(!picked || !themes.includes(picked)) && `${main.label}. `}
          {reasons}
        </p>
        <p>{payoff}</p>
        <p className="habit">{main.idea}</p>
      </>
    ),
    game: (
      <>
        <h1>What it led to in your game</h1>
        <p>{payoff}</p>
      </>
    ),
    other: (
      <>
        <h1>If you'd played {other.san} instead</h1>
        <p>
          That was the next best move, and your winning chances would have been about {Math.round(otherChance)}% instead
          of {Math.round(chance)}%. That's why finding {san} mattered.
        </p>
      </>
    ),
  };
  const playback = useStory({
    main: { idea: highlight.bestStory, game: highlight.gameStory, other: highlight.otherStory }[tab],
    before,
    mine: side,
    intro: words[tab],
    end: {
      idea: { label: 'See what happened in your game ›', go: () => show('game') },
      game: { label: `What if you'd played ${other.san}? ›`, go: () => show('other') },
      other: { label: next === '#' ? 'Done' : 'Next good move ›', go: () => { location.hash = next; } },
    }[tab],
  });
  useStage({
    position: playback.position,
    arrows: useMoveArrow(highlight, playback.atStart && tab !== 'other'),
    onMove: playback.onTry,
  });

  return (
    <>
      <div className="toggle three" role="group" aria-label="What to look at">
        <button aria-pressed={tab === 'idea'} onClick={() => show('idea')}>The idea</button>
        <button aria-pressed={tab === 'game'} onClick={() => show('game')}>Your game</button>
        <button aria-pressed={tab === 'other'} onClick={() => show('other')}>If {other.san}</button>
      </div>
      {playback.view}
      <a className="button wide" href={next}>{next === '#' ? 'Back to home' : 'Next good move'}</a>
    </>
  );
}
