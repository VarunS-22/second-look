/** Weighs up what your opponent could play, so you can see why one reply works and another doesn't. */
import { Chess } from 'chess.js';
import type { Evaluation } from './engine';
import { problemsWith, reasonsFor, sentence, tellStory } from './explain';
import type { Story } from './explain';
import { CLOSE_ENOUGH } from './lesson';
import type { Color } from './lichess';
import { winningChance } from './moments';

export interface Reply {
  uci: string;
  san: string;
  /** How it compares with the best thing they could do. */
  standing: 'best' | 'close' | 'worse';
  /** Why, in a sentence or two. */
  why: string;
  /** Where it leads, if anything gets won or lost. */
  outcome: string;
  /** The whole line from the start of the lesson, through this reply, to where it leads. */
  story: Story;
}

/** A clear difference in what gets won or lost, in pawns. */
const CLEAR_LOSS = 2;

const step = (chess: Chess, uci: string) =>
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

/**
 * Compares one reply with the best one.
 * `reply.line` and `best.line` both start with your opponent's move, and `sofar` is
 * how the position came about from `start`.
 */
export function weighReply(start: string, sofar: string[], reply: Evaluation, best: Evaluation, mine: Color): Reply {
  const tell = ({ line }: Evaluation) => tellStory(start, [...sofar, ...line], mine, sofar.length);
  const chess = new Chess(start);
  for (const uci of sofar) step(chess, uci);
  const fen = chess.fen();
  const move = step(chess, reply.line[0]);
  const story = tell(reply);
  const { lan: uci, san } = move;
  const reasons = sentence(reasonsFor(fen, move, 'them').slice(0, 2));
  if (reply.line[0] === best.line[0]) {
    return { uci, san, story, outcome: story.result, standing: 'best', why: reasons || 'Nothing forces it, but Stockfish rates it highest.' };
  }

  const bestStory = tell(best);
  const bestSan = step(new Chess(fen), best.line[0]).san;
  const theirLoss = winningChance(reply, mine) - winningChance(best, mine);
  // In a one-sided game winning chances barely move, so look at what gets taken as well.
  const material = story.settled && bestStory.settled && story.net - bestStory.net >= CLEAR_LOSS;
  if (theirLoss <= CLOSE_ENOUGH && !material) {
    return { uci, san, story, outcome: story.result, standing: 'close', why: `${reasons} It's nearly as good as ${bestSan}.`.trim() };
  }

  // "Worse for them, and you're a pawn down" sounds wrong unless it says compared with what.
  const outcome =
    story.net < 0 && story.result
      ? `${story.result.slice(0, -1)}, but that still leaves you better off than ${bestSan} would.`
      : story.result;
  if (chess.isGameOver() || !reply.line[1]) {
    return { uci, san, story, outcome, standing: 'worse', why: `It ends the game, and ${bestSan} was better for them.` };
  }
  const after = chess.fen();
  const answer = step(chess, reply.line[1]);
  const problem = problemsWith(fen, move, 'them')[0] ?? '';
  const strength = sentence(reasonsFor(after, answer).slice(0, 2));
  return {
    uci,
    san,
    story,
    outcome,
    standing: 'worse',
    why: [problem, `Your best answer is ${answer.san}.`, strength || `There's no quick win, but ${bestSan} was better for them.`]
      .filter(Boolean)
      .join(' '),
  };
}
