/**
 * Works out WHY a move is good or bad, using only facts that can be checked on the board:
 * what is attacked, what is defended, and who is ahead once the captures stop.
 */
import { Chess } from 'chess.js';
import type { Color as Side, Move, PieceSymbol, Square } from 'chess.js';
import type { Position } from './game';
import type { Color } from './lichess';
import { toPosition } from './positions';

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};
const side = (color: Color): Side => (color === 'white' ? 'w' : 'b');
const flip = (color: Side): Side => (color === 'w' ? 'b' : 'w');
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export interface Target {
  square: Square;
  piece: PieceSymbol;
  /** Pawns' worth won even if the capturing piece is taken back. */
  gain: number;
  /** Whether nothing can take back. */
  free: boolean;
  /** Where the piece that can take it stands. */
  from: Square;
}

const cheapestFirst = (chess: Chess, squares: Square[]) =>
  squares.sort((a, b) => VALUE[chess.get(a)!.type] - VALUE[chess.get(b)!.type]);

/** Plays a capture if it's legal, for as long as `then` runs. */
function tryCapture<T>(chess: Chess, from: Square, to: Square, then: () => T): T | undefined {
  try {
    chess.move({ from, to, promotion: 'q' });
  } catch {
    return undefined; // pinned, or the king would step into check
  }
  const result = then();
  chess.undo();
  return result;
}

const canRetake = (chess: Chess, square: Square): boolean =>
  chess.attackers(square, chess.turn()).some((from) => tryCapture(chess, from, square, () => true));

/** The same position with `color` to move, even if it isn't really their turn. */
function asIfToMove(fen: string, color: Side): Chess {
  const parts = fen.split(' ');
  if (parts[1] !== color) {
    parts[1] = color;
    parts[3] = '-';
  }
  return new Chess(parts.join(' '), { skipValidation: true });
}

const remembered = new Map<string, Map<Square, Target>>();

/**
 * Everything `color` could win with a single capture: something unprotected, or something
 * worth more than the piece taking it. Works even when it isn't their turn, which is how
 * the coach sees threats coming.
 */
export function winnable(fen: string, color: Side): Map<Square, Target> {
  const key = `${color} ${fen}`;
  const known = remembered.get(key);
  if (known) return known;

  const targets = new Map<Square, Target>();
  const chess = asIfToMove(fen, color);
  const pieces = chess.board().flat();
  for (const piece of pieces) {
    if (!piece || piece.color === color || piece.type === 'k') continue;
    for (const from of cheapestFirst(chess, chess.attackers(piece.square, color))) {
      const attacker = VALUE[chess.get(from)!.type];
      const free = tryCapture(chess, from, piece.square, () => !canRetake(chess, piece.square));
      if (free === undefined) continue;
      const gain = VALUE[piece.type] - (free ? 0 : attacker);
      if (gain > 0) targets.set(piece.square, { square: piece.square, piece: piece.type, gain, free, from });
      break; // the cheapest attacker gives the best deal
    }
  }
  if (remembered.size > 500) remembered.clear();
  remembered.set(key, targets);
  return targets;
}

export const canTakeBack = (move: Move): boolean => canRetake(new Chess(move.after), move.to);

/** New things `move` lets the same side win next. */
export function newThreats(move: Move): Target[] {
  const already = winnable(move.before, move.color);
  return biggest([...winnable(move.after, move.color).values()].filter((target) => !already.has(target.square)));
}

const biggest = (targets: Target[]) => [...targets].sort((a, b) => b.gain - a.gain);
const at = ({ piece, square }: Target) => `${NAME[piece]} on ${square}`;

const HOME: Partial<Record<PieceSymbol, string[]>> = { n: ['b', 'g'], b: ['c', 'f'] };
const homeRank = (color: Side) => (color === 'w' ? '1' : '8');
const isHome = (type: PieceSymbol, square: string, color: Side) =>
  square[1] === homeRank(color) && !!HOME[type]?.includes(square[0]);

const DIRECTIONS: Partial<Record<PieceSymbol, number[][]>> = {
  n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  b: [[1, 1], [1, -1], [-1, -1], [-1, 1]],
  r: [[1, 0], [0, 1], [-1, 0], [0, -1]],
};

/** The squares a knight, bishop or rook could move to, counted the way you would by eye. */
export function reach(fen: string, square: string): string[] {
  const chess = new Chess(fen);
  const piece = chess.get(square as Square);
  const steps = piece && DIRECTIONS[piece.type];
  if (!piece || !steps) return [];
  const squares: string[] = [];
  for (const [dx, dy] of steps) {
    let x = square.charCodeAt(0) - 97 + dx;
    let y = Number(square[1]) - 1 + dy;
    while (x >= 0 && x < 8 && y >= 0 && y < 8) {
      const target = `${String.fromCharCode(97 + x)}${y + 1}` as Square;
      const occupant = chess.get(target);
      if (occupant?.color !== piece.color) squares.push(target);
      if (occupant || piece.type === 'n') break;
      x += dx;
      y += dy;
    }
  }
  return squares;
}

const canCastle = (fen: string, color: Side) => /[KQ]/.test(fen.split(' ')[2].replace(color === 'w' ? /[kq]/g : /[KQ]/g, '').toUpperCase());

/** Whether the squares between king and rook are empty on a side where castling is still allowed. */
export function castlingClear(fen: string, color: Side): boolean {
  const chess = new Chess(fen);
  const rights = chess.getCastlingRights(color);
  const empty = (files: string) => [...files].every((file) => !chess.get(`${file}${homeRank(color)}` as Square));
  return (rights.k && empty('fg')) || (rights.q && empty('bcd'));
}

/** Whose move is being described, so the text can say "your knight" or "their knight". */
export type Mover = 'you' | 'them';

/** What a move achieves, most important first. Each reads after the word "It". */
export function reasonsFor(fen: string, move: Move, mover: Mover = 'you'): string[] {
  const [own, enemy, taker] = mover === 'you' ? ['your', 'the', 'they'] : ['their', 'your', 'you'];
  const me = move.color;
  const them = flip(me);
  const reasons: string[] = [];
  const after = new Chess(move.after);
  if (after.isCheckmate()) return ['is checkmate'];

  if (move.captured) {
    const target = `${enemy} ${NAME[move.captured]} on ${move.to}`;
    if (!canTakeBack(move)) reasons.push(`takes ${target}, and nothing can take back`);
    else if (VALUE[move.captured] > VALUE[move.piece]) {
      reasons.push(`takes ${target}, which is worth more than ${own} ${NAME[move.piece]}`);
    } else reasons.push(`takes ${target}`);
  }
  if (move.promotion) reasons.push(`turns ${own} pawn into a ${NAME[move.promotion]}`);

  // Things they could have won before, but can't any more.
  const dangerBefore = winnable(fen, them);
  const dangerAfter = winnable(move.after, them);
  if (!dangerAfter.has(move.to)) {
    const saved = biggest([...dangerBefore.values()].filter((t) => t.square !== move.from && !dangerAfter.has(t.square)));
    if (dangerBefore.has(move.from)) reasons.push(`gets ${own} ${NAME[move.piece]} out of danger`);
    if (saved.length) reasons.push(`protects ${own} ${at(saved[0])}, which ${taker} could have won`);
  }

  // Things you can win next that you couldn't before.
  if (after.inCheck()) reasons.push('gives check');
  const threats = newThreats(move);
  if (threats.length > 1) {
    reasons.push(`attacks two things at once: ${enemy} ${at(threats[0])} and ${enemy} ${at(threats[1])}`);
  } else if (threats.length) reasons.push(`threatens to take ${enemy} ${at(threats[0])}`);

  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    reasons.push(`gets ${own} king to safety and brings a rook into the game`);
  }
  if (isHome(move.piece, move.from, me)) reasons.push(`brings a new ${NAME[move.piece]} into the game`);
  else if (!move.captured && DIRECTIONS[move.piece]) {
    const [was, now] = [reach(fen, move.from).length, reach(move.after, move.to).length];
    if (now >= was + 3) reasons.push(`gives ${own} ${NAME[move.piece]} more to do: it reaches ${now} squares instead of ${was}`);
  }
  if (move.piece !== 'k' && !castlingClear(fen, me) && castlingClear(move.after, me)) {
    reasons.push(`clears the way for ${mover} to castle`);
  }
  if (move.piece === 'p' && /^[de][45]$/.test(move.to) && !move.captured) reasons.push('claims space in the centre');
  return reasons;
}

/** What's wrong with a move. Each is a full sentence. */
export function problemsWith(fen: string, move: Move, mover: Mover = 'you'): string[] {
  const own = mover === 'you' ? 'your' : 'their';
  const them = flip(move.color);
  const problems: string[] = [];
  const before = winnable(fen, them);
  const now = biggest([...winnable(move.after, them).values()]);
  for (const target of now) {
    // If you just won something as valuable, being taken back is a trade, not a problem.
    if (target.square === move.to) {
      const net = target.gain - (move.captured ? VALUE[move.captured] : 0);
      if (net > 0) {
        problems.push(
          target.free
            ? `${capital(own)} ${NAME[target.piece]} on ${target.square} has nothing protecting it.`
            : `${capital(own)} ${NAME[target.piece]} on ${target.square} can be taken by something worth less.`,
        );
      }
    } else if (before.has(target.square)) problems.push(`It doesn't save ${own} ${at(target)}, which was already in danger.`);
    else problems.push(`It leaves ${own} ${at(target)} ${target.free ? 'with nothing protecting it' : 'open to attack'}.`);
  }
  if (canCastle(fen, move.color) && !canCastle(move.after, move.color) && !/^O-O/.test(move.san)) {
    problems.push(`${capital(own)} king can no longer castle to safety.`);
  }
  return problems.slice(0, 2);
}

export interface StoryStep {
  position: Position;
  /** The move as squares, such as "g1f3", the way Stockfish writes it. */
  uci: string;
  /** What this move does, in a sentence. */
  text: string;
  /** Set when this capture could be answered by taking back, but the line plays something else. */
  untaken?: { by: Mover; retake: string };
}

export interface Story {
  steps: StoryStep[];
  /** Pawns' worth you are ahead (or behind, if negative) at the end, compared with the start. */
  net: number;
  /** How it ends, such as "You end up a pawn down." Empty if nothing was won or lost. */
  result: string;
  /** Whether captures had stopped by the end, so `net` can be trusted. */
  settled: boolean;
}

const LONGEST_STORY = 9;
const QUIET_STORY = 4;

/** Sums up the captures in a sentence. Pieces both sides lost cancel out. */
function describeBalance(won: string, lost: string, net: number): string {
  // A knight and a bishop are worth the same, so they cancel out too.
  let mine = lost;
  const extra = [...won].filter((piece) => {
    const same = mine.includes(piece) ? piece : piece === 'n' ? 'b' : piece === 'b' ? 'n' : '';
    if (!same || !mine.includes(same)) return true;
    mine = mine.replace(same, '');
    return false;
  });
  const ahead = net > 0;
  const [more, less] = ahead ? [extra, [...mine]] : [[...mine], extra];
  const a = (piece: string) => (piece === 'q' ? 'a queen' : `a ${NAME[piece as PieceSymbol]}`);
  if (more.length === 1 && !less.length) return `You end up ${a(more[0])} ${ahead ? 'up' : 'down'}.`;
  if (more.length === 1 && less.length === 1) {
    return ahead ? `You win ${a(more[0])} for ${a(less[0])}.` : `You lose ${a(more[0])} and only get ${a(less[0])} for it.`;
  }
  if (Math.abs(net) === 1) return `You end up slightly ${ahead ? 'ahead' : 'behind'}, by about a pawn.`;
  return `You end up about ${Math.abs(net)} pawns' worth ${ahead ? 'ahead' : 'behind'}.`;
}

/**
 * Tells a line of moves as a story, stopping once its point has been made.
 * `mine` is your colour, so the text can say "you" and "your".
 * `turningPoint` is the move the story is really about, when it isn't the first one.
 */
export function tellStory(fen: string, line: string[], mine: Color, turningPoint = 0): Story {
  const chess = new Chess(fen);
  const me = side(mine);
  const themName = mine === 'white' ? 'Black' : 'White';
  const moves: Move[] = [];
  for (const uci of line.slice(0, turningPoint + LONGEST_STORY + 1)) {
    moves.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
  }

  // The running score, and the points where captures have stopped so it can be trusted.
  let won = '';
  let lost = '';
  let net = 0;
  const totals = moves.map((move, i) => {
    const swing = (move.captured ? VALUE[move.captured] : 0) + (move.promotion ? VALUE[move.promotion] - 1 : 0);
    net += move.color === me ? swing : -swing;
    if (move.captured && move.color === me) won += move.captured;
    if (move.captured && move.color !== me) lost += move.captured;
    const next = moves[i + 1];
    // Quiet means nobody captures next and nobody is about to win a piece.
    const quiet =
      !next?.captured &&
      !next?.promotion &&
      (['w', 'b'] as const).every((color) => [...winnable(move.after, color).values()].every((t) => t.gain < 2));
    return { net, won, lost, quiet };
  });
  const settled = totals.map((total, i) => ({ ...total, i })).filter((total) => total.quiet);
  const last = settled.at(-1);
  // If captures carry on after the last quiet point, the score isn't final, so don't claim one.
  const final = last && !moves.slice(last.i + 1).some((move) => move.captured || move.promotion) ? last : undefined;
  const mate = moves.findIndex((move) => move.san.endsWith('#'));

  let end: number;
  if (mate !== -1) end = mate;
  else if (final?.net) {
    // The first moment the final score is reached and stays that way.
    const lastDifferent = settled.findLastIndex((total) => total.net !== final.net);
    end = settled[lastDifferent + 1].i;
  } else end = -1;
  // Nothing changes hands after the turning point, so just show a few moves.
  const padded = mate === -1 && end < turningPoint;
  if (padded) end = Math.min(turningPoint + QUIET_STORY, moves.length - 1);

  const steps = moves.slice(0, end + 1).map((move, i): StoryStep => {
    const mineToo = move.color === me;
    const who = mineToo ? 'You' : themName;
    const s = mineToo ? '' : 's';
    const previous = moves[i - 1];
    const check = move.san.endsWith('#') ? '. Checkmate' : move.san.endsWith('+') ? ' with check' : '';
    let text: string;
    if (move.captured && previous?.captured && previous.to === move.to) {
      text = `${who} take${s} back with the ${NAME[move.piece]}${check}.`;
    } else if (move.captured) {
      const whose = mineToo ? 'their' : 'your';
      text = `${who} take${s} ${whose} ${NAME[move.captured]} on ${move.to}${check}.`;
      if (!check && !canTakeBack(move)) text += ' Nothing can take back.';
    } else if (/^O-O/.test(move.san)) text = `${who} castle${s}${check}.`;
    else if (move.promotion) text = `${who} turn${s} a pawn into a ${NAME[move.promotion]}${check}.`;
    else {
      text = `${who} move${s} the ${NAME[move.piece]} to ${move.to}${check}`;
      const threats = newThreats(move).slice(0, 2);
      const named = threats.map((target) => `${mineToo ? 'their' : 'your'} ${at(target)}`);
      if (named.length === 2) text += `, attacking ${list(named)} at the same time.`;
      else if (!named.length) text += '.';
      // Moving out of the way can let the piece behind attack.
      else text += threats[0].from === move.to ? `, going after ${named[0]}.` : `, which opens an attack on ${named[0]}.`;
    }
    const next = moves[i + 1];
    const step: StoryStep = { position: toPosition(move), uci: move.lan, text };
    if (move.captured && next?.to !== move.to) {
      const retake = new Chess(move.after).moves({ verbose: true }).filter((reply) => reply.to === move.to);
      const cheapest = retake.sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0];
      if (cheapest) {
        step.untaken = { by: mineToo ? 'them' : 'you', retake: cheapest.lan };
      }
    }
    return step;
  });

  // Padding can stop halfway through an exchange, so use the final count there.
  const total = padded ? final : totals[end];
  let result = '';
  if (mate !== -1) result = moves[mate].color === me ? 'You win.' : 'You lose the game.';
  else if (final?.net && total) result = describeBalance(total.won, total.lost, total.net);
  return {
    steps,
    net: mate !== -1 ? (moves[mate].color === me ? 100 : -100) : (final?.net ?? 0),
    result,
    settled: mate !== -1 || !!final,
  };
}

/** Simple facts about how comfortable a side is, for comparing where two lines end up. */
function comfort(fen: string, color: Side) {
  let sleeping = 0;
  let room = 0;
  for (const row of new Chess(fen).board()) {
    for (const piece of row) {
      if (piece?.color !== color) continue;
      if (isHome(piece.type, piece.square, color)) sleeping++;
      room += reach(fen, piece.square).length;
    }
  }
  return { sleeping, room, castling: canCastle(fen, color) };
}

/** How the better line leaves you compared with the one you chose, when no material is involved. */
export function compareEndings(betterFen: string, chosenFen: string, mine: Color): string[] {
  const better = comfort(betterFen, side(mine));
  const chosen = comfort(chosenFen, side(mine));
  const facts: string[] = [];
  if (better.castling && !chosen.castling) facts.push('you can still castle');
  const woken = chosen.sleeping - better.sleeping;
  if (woken > 0) facts.push(`you have ${woken === 1 ? 'one more piece' : `${woken} more pieces`} in the game`);
  if (better.room >= chosen.room + 5) {
    facts.push(`your knights, bishops and rooks reach ${better.room} squares instead of ${chosen.room}`);
  }
  return facts;
}

export interface Why {
  /** Reasons the better move is strong. Each reads after "It". */
  strengths: string[];
  betterStory: Story;
  /** Full sentences about what's wrong with the chosen move. */
  problems: string[];
  chosenStory: Story;
  /** What's nicer about where the better line ends, if material doesn't tell the story. */
  comparison: string[];
  /** One sentence weighing the two up, when captures decide it. */
  verdict: string;
}

/** Explains the best move and a weaker one side by side. */
export function explain(
  fen: string,
  mine: Color,
  betterLine: string[],
  chosen: { from: string; to: string },
  replyLine: string[],
): Why {
  const first = (uci: string) =>
    new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? 'q' });
  const chosenMove = first(chosen.from + chosen.to);
  const betterStory = tellStory(fen, betterLine, mine);
  const chosenStory = tellStory(fen, [chosenMove.lan, ...replyLine], mine);
  const material = betterStory.net - chosenStory.net >= 1;
  let verdict = '';
  if (material && betterStory.net < 0) verdict = 'You lose something either way, but the better move loses less.';
  else if (material && chosenStory.net >= 0) verdict = 'Your move loses nothing by itself, but it misses a chance to win something.';
  return {
    strengths: reasonsFor(fen, first(betterLine[0])).slice(0, 3),
    betterStory,
    problems: problemsWith(fen, chosenMove),
    chosenStory,
    comparison: material
      ? []
      : compareEndings(betterStory.steps.at(-1)!.position.fen, chosenStory.steps.at(-1)!.position.fen, mine),
    verdict,
  };
}

/** Whether there is something concrete to teach, rather than "trust the computer". */
export const isExplained = (why: Why): boolean =>
  why.betterStory.net - why.chosenStory.net >= 1 || why.problems.length > 0 || why.comparison.length > 0;

const MOST: Partial<Record<PieceSymbol, number>> = { n: 8, b: 13, r: 14 };

export interface Activity {
  square: string;
  piece: PieceSymbol;
  squares: number;
}

/**
 * Your knights, bishops and rooks, fewest squares first, so it matches counting by eye. While knights or bishops are still
 * on their starting squares only those are listed, because rooks naturally come out later.
 */
export function activity(fen: string, mine: Color): Activity[] {
  const color = side(mine);
  const pieces = new Chess(fen)
    .board()
    .flat()
    .filter((piece) => piece?.color === color && MOST[piece.type])
    .map((piece) => ({ square: piece!.square as string, piece: piece!.type, squares: reach(fen, piece!.square).length }));
  const minor = pieces.some(({ piece, square }) => isHome(piece, square, color));
  return pieces
    .filter(({ piece }) => !minor || piece !== 'r')
    .sort((a, b) => a.squares - b.squares || a.squares / MOST[a.piece]! - b.squares / MOST[b.piece]!);
}

/** "It takes the pawn on d4. It also gives check." */
export function sentence([first, ...rest]: string[]): string {
  if (!first) return '';
  // Reasons with a ", which…" part go last, so what follows isn't read as belonging to them.
  const others = rest.sort((a, b) => Number(a.includes(',')) - Number(b.includes(',')));
  return `It ${first}.${others.length ? ` It also ${list(others)}.` : ''}`;
}
