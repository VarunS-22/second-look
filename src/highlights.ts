/** Finds the moves you got right that really mattered, and the bigger idea behind each one. */
import { Chess } from 'chess.js';
import type { Move } from 'chess.js';
import type { Engine, Evaluation, Limit } from './engine';
import { NAME, VALUE, canTakeBack, newThreats, reach, tellStory, winnable } from './explain';
import type { Story } from './explain';
import { replay, resultFor, sideOf } from './game';
import type { Position } from './game';
import type { Color, LichessGame } from './lichess';
import { describe, winningChance } from './moments';
import type { Option } from './moments';

/** Looking at the best two moves tells us how much finding the best one mattered. */
const COMPARE: Limit = { nodes: 40_000, ms: 1_000 };
const CANDIDATES_PER_GAME = 8;
export const MAX_HIGHLIGHTS = 3;
/** Points of winning chance the next best move must cost for yours to have mattered. */
const MATTERED = 10;
/** Quick looks are rough, so allow this much before ruling a move out. */
const NEARLY_BEST = 5;
/** How far ahead to look for what a move led to, counting each side's moves. */
const AFTERMATH = 8;

/**
 * The ideas a move can carry, in the order they're looked for. `label` finishes
 * "What was the point of it?", and `idea` is the lesson to take to other games.
 */
export const THEMES = {
  mate: {
    label: 'It goes straight for the king',
    title: 'Going for the king',
    idea: 'When their king is short of safe squares, checks can matter more than pieces. Look at every check, then ask where the king could go.',
  },
  sacrifice: {
    label: 'It gives something up to get more back',
    title: 'Giving to get',
    idea: 'A sacrifice works when what comes next is worth more than what you give. Count it: what do I lose, what do I win, and can they refuse?',
  },
  fork: {
    label: 'It makes two threats at once',
    title: 'Two threats at once',
    idea: 'They get one move, so they can only deal with one threat. Look for squares where one piece hits two targets. A check counts as a threat too.',
  },
  skewer: {
    label: 'It attacks one piece to win the one behind it',
    title: 'Winning the piece behind',
    idea: 'When two of their pieces stand on one line, attack the front one. When it moves, the one behind falls. This is called a skewer.',
  },
  discovered: {
    label: 'It opens a line for the piece behind it',
    title: 'Opening a line',
    idea: "One move can put two pieces to work: the one that moves and the one behind it. Look for your own pieces standing in front of a bishop, rook or queen.",
  },
  punish: {
    label: 'It wins something they left loose',
    title: 'Seeing what they left behind',
    idea: 'Every move they make also leaves something. After each one, ask: what did that piece protect before it moved?',
  },
  runner: {
    label: 'It pushes a pawn towards becoming a queen',
    title: 'A pawn on the run',
    idea: 'A pawn with no enemy pawns in its way is called a passed pawn. The closer it gets to the end, the more of their pieces have to stop and guard it.',
  },
  trade: {
    label: "It trades pieces while you're ahead",
    title: "Trading when you're ahead",
    idea: "When you have more pieces, even trades help you. Being a knight up matters more when there's little else left to fight back with.",
  },
  protect: {
    label: 'It stops something they were about to take',
    title: 'Stopping their plan first',
    idea: 'Good moves are often about them, not you. Before you choose, ask: if I did nothing, what would they take?',
  },
  escape: {
    label: 'It gets an attacked piece to a better place',
    title: 'Moving away with a purpose',
    idea: "When a piece has to move, don't just run. Look for a safe square where it also does something useful.",
  },
  threat: {
    label: 'It makes a threat they have to answer',
    title: 'Making them respond',
    idea: "While they answer your threat, they aren't carrying out their own plan. That's called having the initiative.",
  },
  castle: {
    label: 'It gets your king safe',
    title: 'King safety first',
    idea: 'Once your king is safe, every other piece is free to attack. Castling also brings a rook towards the middle.',
  },
  develop: {
    label: 'It brings a new piece into the game',
    title: 'Getting everyone playing',
    idea: 'A piece on its starting square is like playing with one fewer. Early on, bringing out a new piece usually beats moving the same one twice.',
  },
  activity: {
    label: 'It gives a piece much more to do',
    title: 'A better square',
    idea: 'With nothing to win or save, move your least active piece to where it reaches more squares. Small gains like this make tactics appear later.',
  },
  centre: {
    label: 'It takes space in the centre',
    title: 'Space in the centre',
    idea: 'Pawns in the centre give your pieces room and take squares away from theirs.',
  },
} as const;

export type Theme = keyof typeof THEMES;

/** How impressive it is to find each idea. Moves most people would play anyway count for less. */
const WEIGHT: Partial<Record<Theme, number>> = { escape: 0.5, punish: 0.7, castle: 0.7, develop: 0.8, trade: 0.8 };

const other = (color: 'w' | 'b') => (color === 'w' ? 'b' : 'w');
const points = (chess: Chess, color: 'w' | 'b') =>
  chess.board().flat().reduce((sum, piece) => sum + (piece?.color === color && piece.type !== 'k' ? VALUE[piece.type] : 0), 0);
const moveFrom = (fen: string, position: Position, uci?: string): Move =>
  new Chess(fen).move(uci ?? { from: position.move!.from, to: position.move!.to, promotion: 'q' });

const file = (square: string) => square.charCodeAt(0);
const rank = (square: string) => Number(square[1]);

/** Whether `middle` is on the straight line from `a` to `b`. */
function isBetween(a: string, middle: string, b: string): boolean {
  const [x1, y1] = [file(middle) - file(a), rank(middle) - rank(a)];
  const [x2, y2] = [file(b) - file(a), rank(b) - rank(a)];
  const straight = x2 === 0 || y2 === 0 || Math.abs(x2) === Math.abs(y2);
  const nearer = Math.max(Math.abs(x1), Math.abs(y1)) < Math.max(Math.abs(x2), Math.abs(y2));
  return straight && nearer && x1 * y2 === x2 * y1 && Math.sign(x1) === Math.sign(x2) && Math.sign(y1) === Math.sign(y2);
}

/** A pawn past the middle that no enemy pawn can block or capture. */
function isRunner(move: Move): boolean {
  if (move.promotion) return true;
  const forward = move.color === 'w' ? 1 : -1;
  if (move.piece !== 'p' || (move.color === 'w' ? rank(move.to) < 5 : rank(move.to) > 4)) return false;
  return !new Chess(move.after).board().flat().some(
    (piece) =>
      piece?.type === 'p' &&
      piece.color !== move.color &&
      Math.abs(file(piece.square) - file(move.to)) <= 1 &&
      (rank(piece.square) - rank(move.to)) * forward > 0,
  );
}

/** A check that wins whatever stands behind the king once it steps aside. */
function isSkewer(move: Move, line: string[] = []): boolean {
  const after = new Chess(move.after);
  if (!after.inCheck() || line[0] !== move.lan || !line[2]) return false;
  const king = after.findPiece({ type: 'k', color: after.turn() })[0];
  after.move(line[1]);
  const next = after.move(line[2]);
  return next.from === move.to && !!next.captured && VALUE[next.captured] >= 3 && isBetween(move.to, king, next.to);
}

/**
 * Every idea that applies to a move, the most important first.
 * `played` is what happened in the game, starting with this move.
 */
export function themesOf(move: Move, best?: Evaluation, played: string[] = []): Theme[] {
  const me = move.color;
  const them = other(me);
  const themes: Theme[] = [];
  const before = new Chess(move.before);
  const check = /[+#]$/.test(move.san);
  const mating = best?.mate !== undefined && best.mate !== 0 && best.mate > 0 === (me === 'w') && Math.abs(best.mate) <= 4;
  if (move.san.endsWith('#') || mating) themes.push('mate');

  const danger = winnable(move.before, them);
  const dangerAfter = winnable(move.after, them);
  const value = move.captured ? VALUE[move.captured] : 0;
  const offered = dangerAfter.get(move.to);
  if (offered && !danger.has(move.from) && offered.gain - value >= 2) themes.push('sacrifice');

  const threats = newThreats(move).filter((threat) => threat.gain >= 1);
  const own = threats.filter((threat) => threat.from === move.to);
  if (!offered && own.length + (check ? 1 : 0) >= 2) themes.push('fork');
  if (isSkewer(move, best?.line) || isSkewer(move, played)) themes.push('skewer');
  if (threats.some((threat) => threat.gain >= 2 && isBetween(threat.from, move.from, threat.square))) themes.push('discovered');

  if (move.captured) {
    if (winnable(move.before, me).has(move.to)) themes.push('punish');
    const ahead = points(before, me) - points(before, them) >= 2;
    if (ahead && canTakeBack(move) && value >= 3 && value === VALUE[move.piece]) themes.push('trade');
  }
  if (isRunner(move)) themes.push('runner');
  if (!offered) {
    const saved = [...danger.values()].some((t) => t.square !== move.from && t.square !== move.to && !dangerAfter.has(t.square));
    if (saved) themes.push('protect');
    if (danger.has(move.from)) themes.push('escape');
  }
  if (!offered && own.length === 1) themes.push('threat');
  if (move.isKingsideCastle() || move.isQueensideCastle()) themes.push('castle');
  const home = me === 'w' ? '1' : '8';
  if (/[nb]/.test(move.piece) && move.from[1] === home && /[bcfg]/.test(move.from[0])) themes.push('develop');
  else if (/[nbr]/.test(move.piece) && !move.captured && reach(move.after, move.to).length >= reach(move.before, move.from).length + 3) {
    themes.push('activity');
  }
  if (move.piece === 'p' && /^[de][45]$/.test(move.to)) themes.push('centre');
  return themes;
}

export interface Candidate {
  ply: number;
  themes: Theme[];
}

/** Whether you were just taking back on the square where they captured, which most people do anyway. */
const isRecapture = (move: Move, previous?: Move) => !!move.captured && !!previous?.captured && previous.to === move.to;

/** Your moves worth a closer look, going by the check that has already been done. */
export function findCandidates(game: LichessGame, username: string, evaluations: Evaluation[]): Candidate[] {
  const side = sideOf(game, username);
  const positions = replay(game);
  const chance = (ply: number) => winningChance(evaluations[ply], side);
  const found: (Candidate & { promise: number })[] = [];
  for (let ply = 3; ply < positions.length; ply++) {
    const after = positions[ply];
    if (after.move?.by !== side) continue;
    const before = positions[ply - 1];
    // Ignore slips, and games that were already decided either way.
    if (chance(ply - 1) - chance(ply) > NEARLY_BEST || chance(ply - 1) > 95 || chance(ply - 1) < 8) continue;
    if (new Chess(before.fen).moves().length < 2) continue;
    const move = moveFrom(before.fen, after);
    if (isRecapture(move, moveFrom(positions[ply - 2].fen, before))) continue;
    const themes = themesOf(move, evaluations[ply - 1]);
    if (!themes.length) continue;
    // How much is at stake: what this wins, what it saves, and how badly they had just slipped.
    const most = (targets: Iterable<{ gain: number }>) => Math.max(0, ...[...targets].map((target) => target.gain));
    const stake =
      Math.max(
        most(winnable(before.fen, other(move.color)).values()),
        most(newThreats(move)),
        move.captured ? VALUE[move.captured] : 0,
        themes[0] === 'mate' ? 9 : 0,
      ) * 3 + Math.max(0, chance(ply - 1) - chance(ply - 2));
    found.push({ ply, themes, promise: stake * (WEIGHT[themes[0]] ?? 1) });
  }
  return found.sort((a, b) => b.promise - a.promise).slice(0, CANDIDATES_PER_GAME);
}

/** The best two moves for each candidate, by position number. Saved so no game is checked twice. */
export type Comparisons = Record<number, Evaluation[]>;

export async function compareCandidates(
  engine: Pick<Engine, 'evaluateOptions'>,
  game: LichessGame,
  candidates: Candidate[],
): Promise<Comparisons> {
  const positions = replay(game);
  const comparisons: Comparisons = {};
  for (const { ply } of candidates) {
    comparisons[ply] = await engine.evaluateOptions(positions[ply - 1].fen, COMPARE, 2);
  }
  return comparisons;
}

export interface Highlight {
  gameId: string;
  won: boolean;
  ply: number;
  moveNumber: number;
  side: Color;
  before: Position;
  after: Position;
  themes: Theme[];
  /** Your winning chances with the move you found, and with the next best one. */
  chance: number;
  otherChance: number;
  other: Option;
  /** Best play after your move, what really happened, and the next best move. */
  bestStory: Story;
  gameStory: Story;
  otherStory: Story;
  /** Your winning chances a few moves later. */
  chanceLater: number;
  /** What the move led to in the game. */
  payoff: string;
}

const COUNT = ['', 'Your next move', 'Two moves later', 'Three moves later', 'Four moves later'];

/** What really happened next, using only things that can be seen in the game. */
function payoffOf(line: Move[], targets: string[], chances: [number, number], story: Story): string {
  const [first, ...rest] = line;
  if (first.san.endsWith('#')) return 'It ended the game on the spot.';
  let square: string | undefined = first.to;
  for (const [i, move] of rest.entries()) {
    const mine = move.color === first.color;
    if (!mine && move.to === square) square = undefined;
    if (mine && move.captured && story.net > 0 && VALUE[move.captured] >= 3) {
      const when = COUNT[(i + 1) / 2];
      const taken = `their ${NAME[move.captured]} on ${move.to}`;
      if (move.from === square) return i === 1 ? `With your next move, the same ${NAME[move.piece]} took ${taken}.` : `${when}, that same ${NAME[move.piece]} took ${taken}.`;
      if (targets.includes(move.to)) return i === 1 ? `With your next move you took ${taken}, which this move had set up.` : `${when} you took ${taken}, which this move had set up.`;
    }
    if (mine && move.from === square) square = move.to;
  }
  const [now, later] = chances.map(Math.round);
  if (rest.some((move) => move.san.endsWith('#') && move.color === first.color)) return 'A few moves later it was checkmate.';
  if (later >= now + 8) return `Over the next few moves your winning chances went from ${now}% to ${later}%.`;
  if (later <= now - 10) return `It slipped away later, though: a few moves on, your winning chances had dropped from ${now}% to ${later}%.`;
  return `It kept you on track: a few moves later your winning chances were still about ${later}%.`;
}

/** Keeps the candidates where the move you found was best and the next best was clearly worse. */
export function findHighlights(
  game: LichessGame,
  username: string,
  evaluations: Evaluation[],
  comparisons: Comparisons,
): Highlight[] {
  const side = sideOf(game, username);
  const positions = replay(game);
  return Object.entries(comparisons).flatMap(([key, [best, second]]) => {
    const ply = Number(key);
    const before = positions[ply - 1];
    const after = positions[ply];
    if (!second) return [];
    const move = moveFrom(before.fen, after);
    if (best.line[0] !== move.lan) return [];
    const chance = winningChance(best, side);
    const otherChance = winningChance(second, side);
    const alternative = describe(before.fen, second);
    if (chance - otherChance < MATTERED || !alternative) return [];
    const played = positions.slice(ply, ply + AFTERMATH + 1).map((position, i) => moveFrom(positions[ply - 1 + i].fen, position));
    const line = played.map(({ lan }) => lan);
    const themes = themesOf(move, best, line);
    if (!themes.length) return [];
    const gameStory = tellStory(before.fen, line, side);
    const chanceLater = winningChance(evaluations[ply + played.length - 1], side);
    const bestStory = tellStory(before.fen, best.line, side);
    const otherStory = tellStory(before.fen, second.line, side);
    // Pieces aren't everything, so say so when counting them would point the wrong way.
    const add = (story: Story, more: string) => {
      if (story.result) story.result = `${story.result.slice(0, -1)}, but ${more}.`;
    };
    if (bestStory.net < 0) add(bestStory, `your position is better than after ${alternative.san}`);
    if (otherStory.net > 0) add(otherStory, `your position is worse than after ${move.san}`);
    const misleading = gameStory.net < 0 ? chanceLater > chance - 5 : gameStory.net > 0 && chanceLater < chance - 10;
    if (misleading && Math.abs(gameStory.net) < 100) add(gameStory, `a few moves later your winning chances were about ${Math.round(chanceLater)}%`);
    return [{
      gameId: game.id,
      won: resultFor(game, side) === 'win',
      ply,
      moveNumber: Math.ceil(ply / 2),
      side,
      before,
      after,
      themes,
      chance,
      otherChance,
      other: alternative,
      bestStory,
      gameStory,
      otherStory,
      chanceLater,
      payoff: payoffOf(played, newThreats(move).map(({ square }) => square), [chance, chanceLater], gameStory),
    }];
  });
}

/** The few most worth showing. Moves from wins count for more, and different ideas come before repeats. */
export function pickHighlights(highlights: Highlight[]): Highlight[] {
  const score = ({ chance, otherChance, chanceLater, themes, won }: Highlight) =>
    (chance - otherChance) * (WEIGHT[themes[0]] ?? 1) * (won ? 1.25 : 1) * (chanceLater < chance - 25 ? 0.6 : 1);
  const sorted = [...highlights].sort((a, b) => score(b) - score(a));
  const firsts = sorted.filter((one) => sorted.find(({ themes }) => themes[0] === one.themes[0]) === one);
  return [...firsts, ...sorted.filter((one) => !firsts.includes(one))].slice(0, MAX_HIGHLIGHTS);
}

/** The right answer and two ideas that don't apply, in an order that stays the same each time. */
export function ideasToChooseFrom({ themes, ply, after }: Highlight): Theme[] {
  const { san, to } = after.move!;
  // Leave out answers you could fairly argue for.
  const arguable = new Set<Theme>(themes);
  if (/[+#]/.test(san)) arguable.add('mate').add('threat');
  if (san.includes('x')) arguable.add('punish').add('trade');
  if (/^[de][45]$/.test(to)) arguable.add('centre');
  if (themes.some((theme) => ['fork', 'discovered', 'skewer', 'mate'].includes(theme))) arguable.add('threat');
  if (themes.includes('develop') || themes.includes('castle')) arguable.add('activity').add('develop');
  const wrong = (Object.keys(THEMES) as Theme[]).filter((theme) => !arguable.has(theme));
  const first = wrong[ply % wrong.length];
  const second = wrong[(ply + 5) % wrong.length];
  const options = [first, second];
  options.splice(ply % 3, 0, themes[0]);
  return options;
}

export const highlightKey = ({ gameId, ply }: Highlight): string => `${gameId}-${ply}-good`;
