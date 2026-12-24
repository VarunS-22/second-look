/** What each side is trying to do in the openings club players meet most. */
export interface Idea {
  white: string;
  black: string;
}

const IDEAS: Record<string, Idea> = {
  'Italian Game': {
    white: 'Point the bishop at f7, castle early, then push c3 and d4 to take over the centre.',
    black: 'Match White piece for piece: Bc5 or Nf6, castle, and be ready to answer d4.',
  },
  'Scotch Game': {
    white: 'Open the centre at once with d4, so your pieces get out quickly.',
    black: 'Take on d4, then hit the knight that lands there with Bc5, or the e4 pawn with Nf6.',
  },
  'Four Knights Game': {
    white: 'Get both knights out, then choose between a quiet game and opening the centre with d4.',
    black: 'Copy the good development, castle, and strike with d5 when it works.',
  },
  'Three Knights Opening': {
    white: 'Develop quickly and prepare d4.',
    black: 'Bring out the second knight. That usually leads to the Four Knights.',
  },
  'Ruy Lopez': {
    white: 'Put pressure on the knight that guards e5, castle, and build a big centre with c3 and d4.',
    black: 'Question the bishop with a6, get castled, and give e5 solid support.',
  },
  'Ponziani Opening': {
    white: 'Play c3 to back up d4 and build a strong pawn centre. The cost is that c3 takes your knight’s best square.',
    black: 'Hit the centre straight away with Nf6 or d5, before White has it built.',
  },
  "Petrov's Defense": {
    white: 'Take on e5, step back when chased, and use your lead in development.',
    black: "Attack e4 instead of defending e5. Chase the knight with d6 before you take on e4.",
  },
  'Philidor Defense': {
    white: 'Take space with d4 while Black is a little cramped.',
    black: 'Hold e5 with a pawn, then finish development and castle.',
  },
  'Vienna Game': {
    white: 'Guard e4 first, then attack with f4 or Bc4.',
    black: 'Play Nf6 and look for d5 to challenge the centre.',
  },
  "Bishop's Opening": {
    white: 'Aim at f7 before showing where your knight goes.',
    black: 'Play Nf6 to hit e4 at once.',
  },
  'Center Game': {
    white: 'Open the middle early. The catch is that your queen comes out and can be chased.',
    black: 'Gain time by attacking the queen with Nc6, then develop quickly.',
  },
  "King's Pawn Game": {
    white: 'Take space, develop towards the centre and castle.',
    black: 'Hold your share of the centre and develop with threats when you can.',
  },
  "King's Knight Opening": {
    white: 'Attack e5 while developing, then decide how to open the centre.',
    black: 'Protect e5 with Nc6 and get your pieces out.',
  },
  "King's Gambit": {
    white: 'Give up the f-pawn to pull Black away from the centre and open lines at the king.',
    black: 'Take the pawn, then return it if that gets your pieces out safely.',
  },
  'Scandinavian Defense': {
    white: 'Take on d5, then attack the queen as you develop.',
    black: 'Challenge e4 at once, then find the queen a safe square.',
  },
  'Sicilian Defense': {
    white: 'Open the centre with d4 and use your lead in development to attack.',
    black: 'Trade a side pawn for a centre pawn, then play on the queenside.',
  },
  'French Defense': {
    white: 'Take the space you are given and keep the centre closed or controlled.',
    black: 'Attack the pawn chain with c5. Your light-squared bishop is the piece to find a job for.',
  },
  'Caro-Kann Defense': {
    white: 'Take space with d4 and develop freely.',
    black: 'Challenge e4 with d5, and get your light-squared bishop out before closing the door with e6.',
  },
  'Pirc Defense': {
    white: 'Build a big centre and attack before Black strikes back.',
    black: 'Let White take the centre, castle, then hit it with e5 or c5.',
  },
  'Modern Defense': {
    white: 'Take the centre and develop calmly behind it.',
    black: 'Put the bishop on g7 and attack the centre from a distance.',
  },
  'Alekhine Defense': {
    white: 'Take space by chasing the knight, but don’t push further than you can support.',
    black: 'Lure the pawns forward, then attack them.',
  },
  "Queen's Gambit": {
    white: 'Offer the c-pawn to pull Black’s d-pawn away from the centre.',
    black: 'Either hold d5, or take on c4 and give the pawn back while you develop.',
  },
  "Queen's Pawn Game": {
    white: 'Control e5, develop, and choose when to play c4 or e4.',
    black: 'Hold d5, get your pieces out, and break with c5 or e5 when you are ready.',
  },
  'English Opening': {
    white: 'Control d5 from the side and develop behind it.',
    black: 'Take the centre you are offered with e5, or mirror White.',
  },
  'Hungarian Opening': {
    white: 'Put the bishop on g2 and influence the centre from the side.',
    black: 'Take the centre you are offered with pawns, and develop behind them.',
  },
  'Zukertort Opening': {
    white: 'Develop first and decide about the centre later. It often turns into another opening.',
    black: 'Take a share of the centre with d5 and develop.',
  },
  'Nimzowitsch Defense': {
    white: 'Take the centre with d4 and develop. Black has not challenged it yet.',
    black: 'Provoke White’s centre pawns, then attack them with d5 or e5.',
  },
  'Owen Defense': {
    white: 'Take the centre, then protect e4 before you push anything.',
    black: 'Aim the bishop on b7 at e4 and attack that pawn again and again.',
  },
  "King's Indian Defense": {
    white: 'Build a big centre and gain space on the queenside.',
    black: 'Let White have the centre, castle, then strike with e5 and attack the king.',
  },
  'Indian Defense': {
    white: 'Take space with c4 and develop.',
    black: 'Stop e4 with the knight first, then choose how to challenge the centre.',
  },
  'Dutch Defense': {
    white: 'Use the holes f5 leaves around the king.',
    black: 'Control e4 and aim your pieces at the kingside.',
  },
};

const LIKE: Record<string, string> = {
  "Queen's Gambit Declined": "Queen's Gambit",
  "Queen's Gambit Accepted": "Queen's Gambit",
  'Slav Defense': "Queen's Gambit",
  'Tarrasch Defense': "Queen's Gambit",
  'Semi-Slav Defense': "Queen's Gambit",
  'London System': "Queen's Pawn Game",
  "King's Gambit Accepted": "King's Gambit",
  "King's Gambit Declined": "King's Gambit",
};

/** The part of a name before the variation: "Italian Game: Two Knights Defense" is an "Italian Game". */
export const familyOf = (name: string): string => name.split(/[:,]/)[0].trim();

export function ideaOf(name: string): Idea | undefined {
  const family = familyOf(name);
  return IDEAS[LIKE[family] ?? family];
}
