import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { THEMES, findCandidates, findHighlights, ideasToChooseFrom, pickHighlights, themesOf } from '../src/highlights';
import type { Highlight } from '../src/highlights';
import type { LichessGame } from '../src/lichess';

const themes = (fen: string, san: string, line: string[] = []) =>
  themesOf(new Chess(fen).move(san), line.length ? { cp: 0, line } : undefined);

describe('naming the idea behind a move', () => {
  it('sees a knight checking the king and hitting the queen', () => {
    expect(themes('r3k2r/pp3p2/4bq1p/4B1p1/1b1n4/4Q3/PP1N1PPP/R3KB1R b KQkq - 4 17', 'Nc2+')[0]).toBe('fork');
  });

  it('sees a skewer only when the piece behind really falls', () => {
    const fen = '8/8/7p/6kP/5RP1/5K2/8/6r1 b - - 25 60';
    expect(themes(fen, 'Rf1+', ['g1f1', 'f3e3', 'f1f4'])[0]).toBe('skewer');
    expect(themes(fen, 'Rf1+', ['g1f1', 'f3g3', 'f1a1'])).not.toContain('skewer');
  });

  it('sees a line being opened, but not for a piece that was never in the way', () => {
    // The bishop steps off the d-file, so the rook now attacks the queen.
    expect(themes('3qk3/8/8/8/3B4/8/8/3RK3 w - - 0 1', 'Be3')).toContain('discovered');
    expect(themes('3qk3/8/8/8/8/4B3/8/3RK3 w - - 0 1', 'Bf4')).not.toContain('discovered');
  });

  it('knows a pawn on the run from one that can be stopped by another pawn', () => {
    expect(themes('4k3/8/8/3P4/8/8/8/4K3 w - - 0 1', 'd6')).toContain('runner');
    expect(themes('4k3/4p3/8/2P5/8/8/8/4K3 w - - 0 1', 'c6')).toContain('runner');
    expect(themes('4k3/1p6/8/2P5/8/8/8/4K3 w - - 0 1', 'c6')).not.toContain('runner');
    expect(themes('4k3/8/8/8/2p5/8/8/4K3 b - - 0 1', 'c3')).toContain('runner');
  });

  it('calls an even swap a good trade only when you are ahead', () => {
    expect(themes('3rk3/8/8/8/8/8/3N4/3RK3 w - - 0 1', 'Nb3')).not.toContain('trade');
    expect(themes('3rk3/8/8/8/8/2N5/8/3RK3 w - - 0 1', 'Rxd8+')).toContain('trade');
    expect(themes('3rk3/8/8/8/8/8/8/3RK3 w - - 0 1', 'Rxd8+')).not.toContain('trade');
  });
});

// 1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#
const TRAP = {
  id: 'trap',
  winner: 'black',
  status: 'mate',
  players: { white: { user: { id: 'rival', name: 'Rival' } }, black: { user: { id: 'learner', name: 'Learner' } } },
  moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
} as unknown as LichessGame;
const evaluations = [20, 20, 20, 20, 20, 20, 90, -20, -20, -300, -300, -350, -400, -900, 0].map((cp) => ({ cp, line: ['a1a1'] }));
const best = { cp: -300, line: ['g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3'] };
const second = { cp: 200, line: ['g5f6', 'f7h8'] };

describe('finding the good moves that mattered', () => {
  it('looks at your own moves only, leaving out slips', () => {
    const plies = findCandidates(TRAP, 'Learner', evaluations).map(({ ply }) => ply);
    expect(plies.length).toBeGreaterThan(0);
    expect(plies.every((ply) => ply % 2 === 0)).toBe(true);
    expect(plies).not.toContain(6); // 3...Nd4 made things worse
  });

  it('explains what the move led to in the game', () => {
    const [highlight] = findHighlights(TRAP, 'Learner', evaluations, { 10: [best, second] });
    expect(highlight).toMatchObject({ won: true, moveNumber: 5, side: 'black', payoff: 'A few moves later it was checkmate.' });
    expect(highlight.themes[0]).toBe('fork'); // the pawn's gone, and now the rook and e4 are attacked
    expect(highlight.gameStory.result).toBe('You win.');
  });

  it('ignores moves that had an equally good alternative, or that were not best', () => {
    expect(findHighlights(TRAP, 'Learner', evaluations, { 10: [best, { ...second, cp: -260 }] })).toEqual([]);
    expect(findHighlights(TRAP, 'Learner', evaluations, { 10: [{ ...second, cp: -400 }, best] })).toEqual([]);
    expect(findHighlights(TRAP, 'Learner', evaluations, { 10: [best] })).toEqual([]);
  });

  it('shows different ideas before repeats', () => {
    const one = (ply: number, theme: string, otherChance: number) =>
      ({ ply, themes: [theme], chance: 90, chanceLater: 90, otherChance, won: true }) as unknown as Highlight;
    const picked = pickHighlights([one(1, 'fork', 10), one(2, 'fork', 20), one(3, 'fork', 30), one(4, 'protect', 70)]);
    expect(picked.map(({ ply }) => ply)).toEqual([1, 4, 2]);
  });
});

describe('asking what the point was', () => {
  it('always offers one right answer and two that are clearly wrong', () => {
    for (const theme of Object.keys(THEMES)) {
      for (let ply = 1; ply < 40; ply++) {
        const highlight = { ply, themes: [theme], after: { move: { san: 'Qxd4+', to: 'd4' } } } as unknown as Highlight;
        const options = ideasToChooseFrom(highlight);
        expect(new Set(options).size).toBe(3);
        expect(options.filter((option) => option === theme)).toHaveLength(1);
        expect(options.filter((option) => option !== theme && ['mate', 'punish', 'trade', 'centre'].includes(option))).toEqual([]);
      }
    }
  });
});
