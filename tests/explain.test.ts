import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { activity, explain, isExplained, problemsWith, reach, reasonsFor, tellStory, winnable } from '../src/explain';

const move = (fen: string, san: string) => new Chess(fen).move(san);
const reasons = (fen: string, san: string) => reasonsFor(fen, move(fen, san));
const problems = (fen: string, san: string) => problemsWith(fen, move(fen, san));
const targets = (fen: string, color: 'w' | 'b') =>
  [...winnable(fen, color).values()].map(({ square, gain, free }) => ({ square, gain, free }));

const FREE_KNIGHT = '4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1';
const GUARDED_KNIGHT = '4k3/8/2p5/3n4/8/8/8/3RK3 w - - 0 1';

describe('what can be won', () => {
  it('sees unprotected pieces, but not a rook for a guarded knight', () => {
    expect(targets(FREE_KNIGHT, 'w')).toEqual([{ square: 'd5', gain: 3, free: true }]);
    expect(targets(GUARDED_KNIGHT, 'w')).toEqual([]);
  });

  it('sees a cheap piece attacking a dear one, even when guarded', () => {
    // White pawn e4 attacks the knight on d5, which the c6 pawn guards.
    expect(targets('4k3/8/2p5/3n4/4P3/8/8/4K3 w - - 0 1', 'w')).toEqual([{ square: 'd5', gain: 2, free: false }]);
  });

  it('works when it is the other side’s turn', () => {
    expect(targets(FREE_KNIGHT.replace(' w ', ' b '), 'w')).toHaveLength(1);
  });

  it('ignores a pinned attacker', () => {
    // The rook on e2 is pinned to its king by the rook on e8, so it can't take the knight.
    const squares = targets('k3r3/8/8/8/8/8/n3R3/4K3 w - - 0 1', 'w').map((target) => target.square);
    expect(squares).toEqual(['e8']);
  });

  it('ignores a pinned defender', () => {
    // The e7 rook guards a7 but is pinned to its king by the rook on e1.
    expect(targets('4k3/n3r3/8/8/8/8/8/R3RK2 w - - 0 1', 'w')).toContainEqual({ square: 'a7', gain: 3, free: true });
  });
});

describe('why a move is good', () => {
  it('explains a free capture', () => {
    expect(reasons(FREE_KNIGHT, 'Rxd5')[0]).toBe('takes the knight on d5, and nothing can take back');
  });

  it('explains a fork', () => {
    expect(reasons('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc7+')).toContain('gives check');
    expect(reasons('4k3/8/r3r3/8/8/3N4/8/6K1 w - - 0 1', 'Nc5')).toContain(
      'attacks two things at once: the rook on a6 and the rook on e6',
    );
  });

  it('explains rescuing and protecting', () => {
    expect(reasons('3rk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Nc3')).toContain('gets your knight out of danger');
    expect(reasons('3rk3/8/8/3N4/8/8/4P3/4K3 w - - 0 1', 'e4')).toContain(
      'protects your knight on d5, which they could have won',
    );
  });

  it('explains castling and bringing pieces out', () => {
    expect(reasons('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'O-O')[0]).toMatch(/king to safety/);
    expect(reasons('4k3/8/8/8/8/8/4P3/4K1N1 w - - 0 1', 'Nf3')).toContain('brings a new knight into the game');
  });
});

describe('what is wrong with a move', () => {
  it('spots a piece put where it can be taken', () => {
    expect(problems('3rk3/8/8/8/8/2N5/8/4K3 w - - 0 1', 'Nd5')).toEqual(['Your knight on d5 has nothing protecting it.']);
  });

  it('spots a piece left behind', () => {
    // The pawn guards the knight until it steps forward.
    expect(problems('3rk3/8/8/3N4/4P3/8/8/4K3 w - - 0 1', 'e5')).toEqual([
      'It leaves your knight on d5 with nothing protecting it.',
    ]);
  });

  it('spots an ignored threat', () => {
    expect(problems('3rk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'Kf2')).toEqual([
      "It doesn't save your knight on d5, which was already in danger.",
    ]);
  });

  it('does not call an even trade a problem', () => {
    expect(problems('3rk3/8/8/3n4/8/2N5/8/4K3 w - - 0 1', 'Nxd5')).toEqual([]);
  });
});

describe('telling the story of a line', () => {
  it('names each capture, recapture and the result', () => {
    const fen = '3rk3/8/8/8/8/2N1P3/8/4K3 w - - 0 1';
    const story = tellStory(fen, ['c3d5', 'd8d5', 'e1e2', 'e8e7'], 'white');
    expect(story.steps.map((step) => step.text)).toEqual([
      'You move the knight to d5.',
      'Black takes your knight on d5. Nothing can take back.',
    ]);
    expect(story.result).toBe('You end up a knight down.');
  });

  it('describes a swap from both sides', () => {
    const fen = '3rk3/8/8/8/8/8/3Q4/4K3 w - - 0 1';
    expect(tellStory(fen, ['d2d8', 'e8d8'], 'white').result).toBe('You lose a queen and only get a rook for it.');
    expect(tellStory(fen, ['d2d8', 'e8d8'], 'black').result).toBe('You win a queen for a rook.');
  });

  it('notices when a capture could be answered but is not', () => {
    // Black's pawn could take back on d5, but the line plays a king move instead.
    const story = tellStory('4k3/8/2p5/3n4/4P3/8/8/4K3 w - - 0 1', ['e4d5', 'e8d7', 'e1d2'], 'white');
    expect(story.steps[0].untaken).toMatchObject({ by: 'them', capture: 'e4d5', retake: 'c6d5' });
    const taken = tellStory('4k3/8/2p5/3n4/4P3/8/8/4K3 w - - 0 1', ['e4d5', 'c6d5', 'e1d2'], 'white');
    expect(taken.steps[0].untaken).toBeUndefined();
  });

  it('makes no claim while captures are still going', () => {
    const story = tellStory(GUARDED_KNIGHT, ['d1d5'], 'white');
    expect(story).toMatchObject({ net: 0, result: '' });
  });

  it('ends at checkmate', () => {
    const story = tellStory('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', ['a1a8'], 'white');
    expect(story.steps[0].text).toBe('You move the rook to a8. Checkmate.');
    expect(story.result).toBe('You win.');
  });
});

describe('comparing two moves', () => {
  it('explains a missed capture', () => {
    const why = explain(FREE_KNIGHT, 'white', ['d1d5', 'e8e7', 'd5d1'], { from: 'e1', to: 'e2' }, ['d5c3', 'e2d2', 'c3d1']);
    expect(why.betterStory.result).toBe('You end up a knight up.');
    expect(isExplained(why)).toBe(true);
  });
});

describe('finding the least active piece', () => {
  it('counts squares like a person would', () => {
    expect(reach('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1', 'd4')).toHaveLength(8);
    expect(reach('4k3/8/8/8/8/8/8/N3K3 w - - 0 1', 'a1')).toHaveLength(2);
    expect(reach('4k3/8/8/8/8/2p5/1P6/B3K3 w - - 0 1', 'a1')).toEqual([]); // blocked by its own pawn
  });

  it('puts sleeping knights and bishops before rooks', () => {
    const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(activity(start, 'white').map((piece) => piece.piece)).not.toContain('r');
    expect(activity('4k3/8/8/8/3N4/P7/1P6/R3K3 w - - 0 1', 'white')[0]).toMatchObject({ square: 'a1', piece: 'r' });
  });

  it('puts the piece with the fewest squares first, so counting by eye gives the same answer', () => {
    // A bishop can reach far more than 4 squares, but 3 is still the lowest number on the board.
    const pieces = activity('4k3/8/8/3P1P2/4B3/8/8/1N5K w - - 0 1', 'white');
    expect(pieces.map(({ square, squares }) => [square, squares])).toEqual([['b1', 3], ['e4', 4]]);
  });
});
