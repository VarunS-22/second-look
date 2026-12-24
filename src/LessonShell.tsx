import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Board } from './Board';
import type { Position } from './game';
import type { Color } from './lichess';
import { StageContext } from './stage';
import type { Scene } from './stage';

interface Props {
  start: Position;
  side: Color;
  /** Changes whenever a new screen begins. */
  screen: string;
  back: { href: string; label: string };
  /** Where you are, shown at the top. */
  place: ReactNode;
  children: ReactNode;
}

/** The frame every lesson shares: one board that stays put, with the words beside or below it. */
export function LessonShell({ start, side, screen, back, place, children }: Props) {
  const [scene, setScene] = useState<Scene>({ position: start });
  const panel = useRef<HTMLDivElement>(null);
  // The newest message is always at the top, so go back there whenever something happens.
  useLayoutEffect(() => {
    panel.current?.scrollTo(0, 0);
  }, [screen, scene.position]);

  return (
    <StageContext value={setScene}>
      <main className="moment lesson">
        <nav aria-label="Lesson">
          <a href={back.href}>‹ {back.label}</a>
          <span className="muted small">{place}</span>
        </nav>
        <Board {...scene} orientation={side} />
        <div className="lesson-panel" ref={panel}>{children}</div>
      </main>
    </StageContext>
  );
}
