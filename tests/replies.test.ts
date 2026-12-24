import { describe, expect, it } from 'vitest';
import { weighReply } from '../src/replies';

// After 1. e4 e5 2. Nf3 Nc6, White has played 3. Bc4 and it's Black's turn. You are White.
const START = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const SOFAR = ['f1c4'];
const best = { cp: 20, line: ['f8c5', 'c2c3', 'g8f6', 'd2d3', 'd7d6', 'e1g1'] };
const weigh = (reply: { cp?: number; mate?: number; line: string[] }) => weighReply(START, SOFAR, reply, best, 'white');

describe('weighing up what your opponent could play', () => {
  it('names the best reply and says what it does for them, not for you', () => {
    const reply = weigh(best);
    expect(reply).toMatchObject({ san: 'Bc5', standing: 'best' });
    expect(reply.why).toBe('It brings a new bishop into the game.');
  });

  it("accepts a reply that's nearly as good", () => {
    const reply = weigh({ cp: 45, line: ['g8f6', 'd2d3', 'f8e7', 'e1g1'] });
    expect(reply.standing).toBe('close');
    expect(reply.why).toContain("It's nearly as good as Bc5.");
  });

  it('shows how to punish a bad reply', () => {
    const reply = weigh({ cp: 900, line: ['d8g5', 'f3g5', 'g8f6', 'd2d3'] });
    expect(reply.standing).toBe('worse');
    expect(reply.why).toContain('Their queen on g5 has nothing protecting it.');
    expect(reply.why).toContain('Your best answer is Nxg5. It takes the queen on g5, and nothing can take back');
    expect(reply.story.result).toBe('You end up a queen up.');
  });

  it("explains how a reply can be worse for them when you still end up behind", () => {
    const behind = { cp: -300, line: ['c6d4', 'f3e5', 'd4c2', 'd1c2', 'g8f6'] };
    const reply = weighReply(START, SOFAR, { cp: -100, line: ['d8g5', 'd2d3', 'g5g2', 'h1g1', 'g2h3', 'b1c3'] }, behind, 'white');
    expect(reply.standing).toBe('worse');
    expect(reply.outcome).toBe('You end up a pawn down, but that still leaves you better off than Nd4 would.');
  });

  it('starts the story at the beginning, so going back still works', () => {
    const { steps } = weigh({ cp: 900, line: ['d8g5', 'f3g5', 'g8f6', 'd2d3'] }).story;
    expect(steps.slice(0, 3).map((step) => step.position.move!.san)).toEqual(['Bc4', 'Qg5', 'Nxg5']);
  });

  it("calls a lost queen worse even when you're already winning easily", () => {
    const winning = { cp: 1500, line: best.line };
    const blunder = { cp: 2500, line: ['d8g5', 'f3g5', 'g8f6', 'd2d3'] };
    expect(weighReply(START, SOFAR, blunder, winning, 'white').standing).toBe('worse');
  });

  it('copes when the reply runs into checkmate', () => {
    // Black ignores the threat on f7.
    const threat = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    const reply = weighReply(threat, [], { mate: 1, line: ['g8f6', 'h5f7'] }, { cp: 0, line: ['g7g6', 'h5f3'] }, 'white');
    expect(reply).toMatchObject({ san: 'Nf6', standing: 'worse' });
    expect(reply.why).toContain('Your best answer is Qxf7#. It is checkmate.');
    expect(reply.story.result).toBe('You win.');
  });
});
