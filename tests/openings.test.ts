import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { LichessGame } from '../src/lichess';
import { ideaOf } from '../src/openingIdeas';
import { Book, commonReplies, costOf, findFixed, habitsOf, isSlip, positionKey, practiceStart, reviewOpening, theoryMove } from '../src/openings';
import type { BookFile } from '../src/openings';

/** Builds a small book from lines such as "e4 e5 Nf3", with each move's games, score and named openings. */
function bookOf(entries: Record<string, [string, number, number, number][]>): Book {
  const positions: BookFile['positions'] = {};
  for (const [line, moves] of Object.entries(entries)) {
    const chess = new Chess();
    for (const san of line.split(' ').filter(Boolean)) chess.move(san);
    const rows = moves.map(([san, ...rest]): [string, number, number, number] => [new Chess(chess.fen()).move(san).lan, ...rest]);
    positions[positionKey(chess.fen())] = [moves.reduce((sum, move) => sum + move[1], 0), 0, rows];
  }
  return new Book({ names: ['Test Opening'], positions });
}

const book = bookOf({
  '': [['e4', 900, 30, 500], ['d4', 100, 25, 400]],
  e4: [['e5', 1000, 30, 200]],
  'e4 e5': [['Nf3', 700, 30, 150], ['Qh5', 200, -40, 1], ['Ke2', 100, -120, 1]],
  'e4 e5 Nf3': [['Nc6', 800, 30, 100], ['f6', 200, 150, 1]],
  'e4 e5 Nf3 Nc6': [['Bc4', 500, 25, 60], ['Bb5', 300, 35, 90], ['h3', 200, -30, 0]],
  'e4 e5 Nf3 Nc6 Bb5': [['a6', 200, 30, 50], ['Nf6', 90, 30, 40], ['h6', 10, 90, 0]],
});
const at = (line: string) => {
  const chess = new Chess();
  for (const san of line.split(' ')) chess.move(san);
  return book.find(chess.fen())!;
};
const game = (id: string, moves: string, createdAt = 1): LichessGame =>
  ({
    id, moves, createdAt, status: 'mate',
    opening: { eco: 'C50', name: 'Italian Game: Two Knights Defense', ply: 4 },
    players: { white: { user: { id: 'learner', name: 'Learner' } }, black: { user: { id: 'rival', name: 'Rival' } } },
  }) as unknown as LichessGame;

describe('reading the opening book', () => {
  it('finds the same position however it was reached', () => {
    const [one, two] = [new Chess(), new Chess()];
    for (const san of ['Nf3', 'Nc6', 'e4', 'e5']) one.move(san);
    for (const san of ['e4', 'e5', 'Nf3', 'Nc6']) two.move(san);
    expect(positionKey(one.fen())).toBe(positionKey(two.fen()));
  });

  it('measures cost from the side of whoever moves', () => {
    expect(costOf(at('e4 e5'), -40, 'white')).toBe(70);
    expect(costOf(at('e4 e5 Nf3'), 150, 'black')).toBe(120);
  });

  it('gives named gambits more room than unknown moves', () => {
    expect(isSlip(70, 0)).toBe(true);
    expect(isSlip(70, 3)).toBe(false);
    expect(isSlip(120, 3)).toBe(true);
  });

  it('teaches the sound move with the most theory behind it', () => {
    expect(theoryMove(at('e4 e5 Nf3 Nc6'), 'white').uci).toBe('f1b5');
  });

  it('prefers a move people play over one only a computer likes, when neither is named', () => {
    const odd = bookOf({ e4: [['a5', 3, -20, 0], ['a6', 150, 10, 0], ['f6', 100, 90, 0]] });
    expect(theoryMove(odd.find(new Chess('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1').fen())!, 'black').uci).toBe('a7a6');
  });

  it('lists what they usually play, leaving out rarities', () => {
    expect(commonReplies(at('e4 e5 Nf3 Nc6 Bb5')).map(({ uci, share }) => [uci, Math.round(share * 100)])).toEqual([['a7a6', 67], ['g8f6', 30]]);
  });
});

describe('reviewing an opening from a game', () => {
  it('finds where you first went wrong, and stops there', () => {
    const report = reviewOpening(book, game('a', 'e4 e5 Nf3 Nc6 h3 d5 Ke2'), 'Learner');
    expect(report.slip).toMatchObject({ ply: 5, cost: 65 });
    expect(report.knownUntil).toBe(4);
    expect(report.theirSlip).toBeUndefined();
  });

  it("notices your opponent's slip as well", () => {
    const report = reviewOpening(book, game('a', 'e4 e5 Nf3 f6 Nxe5'), 'Learner');
    expect(report.theirSlip).toMatchObject({ ply: 4 });
    expect(report.slip).toBeUndefined();
  });

  it("uses Stockfish's check of the game for moves the book has never seen", () => {
    const evaluations = Array.from({ length: 8 }, (_, i) => ({ cp: i === 5 ? -300 : 30, line: [] }));
    expect(reviewOpening(book, game('a', 'e4 e5 Nf3 Nc6 Ng5 d5'), 'Learner', evaluations).slip).toMatchObject({ ply: 5, cost: 335 });
    expect(reviewOpening(book, game('a', 'e4 e5 Nf3 Nc6 Ng5 d5'), 'Learner').slip).toBeUndefined();
  });

  it('starts practice after the move you should have played', () => {
    const start = practiceStart(book, reviewOpening(book, game('a', 'e4 e5 Nf3 Nc6 h3'), 'Learner'))!;
    expect(start.move).toMatchObject({ san: 'Bb5', by: 'white' });
    expect(start.turn).toBe('black');
  });

  it('starts from the last well-known position when nothing went wrong', () => {
    const start = practiceStart(book, reviewOpening(book, game('a', 'e4 e5 Nf3 Nc6 Bb5 a6'), 'Learner'))!;
    expect(start.move?.san).toBe('Bb5');
  });
});

describe('closing the loop', () => {
  const old = game('old', 'e4 e5 Nf3 Nc6 h3', 1);
  const better = game('new', 'e4 e5 Nf3 Nc6 Bc4', 2);

  it('notices when you get a position right that you got wrong before', () => {
    const habits = habitsOf([better, old], 'Learner');
    expect(findFixed(reviewOpening(book, better, 'Learner'), habits, 2)).toMatchObject({ was: 'h3', now: 'Bc4' });
  });

  it("doesn't claim a fix when the old move was fine, or came later", () => {
    const habits = habitsOf([better, old, game('fine', 'e4 e5 Nf3 Nc6 Bb5', 1.5)], 'Learner');
    expect(findFixed(reviewOpening(book, better, 'Learner'), habits, 2)).toBeUndefined();
    expect(findFixed(reviewOpening(book, old, 'Learner'), habits, 1)).toBeUndefined();
  });
});

it('explains openings by family, whatever the variation', () => {
  expect(ideaOf('Italian Game: Two Knights Defense, Knight Attack')).toBe(ideaOf('Italian Game'));
  expect(ideaOf("Queen's Gambit Declined: Exchange Variation")).toBeDefined();
  expect(ideaOf('Something Unheard Of')).toBeUndefined();
});
