# How it works

This guide grows with the app. Each section covers one connection: what we send, what comes back, and why it's done that way.

```
Lichess  ──games──▶  lichess.ts  ──▶  game.ts  ──positions──▶  Board.tsx
                                        │
                                        ├──▶ storage.ts (your browser)
                                        │
                                        └──▶ engine.ts ◀──▶ Stockfish
                                                 │
                                                 └──▶ moments.ts ──▶ explain.ts ──▶ lesson.ts ──▶ MomentView.tsx
```

## 1. Getting games from Lichess

Code: [`src/lichess.ts`](../src/lichess.ts)

### What we send

An **API** is a web address meant for programs instead of people. This one returns a player's finished games:

```
GET https://lichess.org/api/games/user/{username}?max=20&perfType=…&opening=true&clocks=true
Accept: application/x-ndjson
```

| Part | Meaning |
|---|---|
| `GET` | Read data without changing anything |
| `{username}` | Whose games to fetch |
| `max=20` | At most 20 games, newest first |
| `perfType=…` | Standard chess only, no variants |
| `opening=true` | Include the opening's name |
| `clocks=true` | Include the time left after each move |
| `Accept` | Send JSON instead of PGN, the usual chess text format |

"Load older games" sends the same request plus `until=`, set to just before the oldest game we have.

Public games don't need a password or key.

### What comes back

One game per line. This is a shortened, invented example, spread out so it's easier to read:

```json
{
  "id": "example1",
  "status": "mate",
  "winner": "white",
  "players": {
    "white": { "user": { "id": "learner", "name": "Learner" }, "rating": 1100 },
    "black": { "user": { "id": "rival", "name": "Rival" }, "rating": 1120 }
  },
  "opening": { "eco": "C20", "name": "King's Pawn Game", "ply": 3 },
  "moves": "e4 e5 Qh5 Nc6 Bc4 Nf6 Qxf7#",
  "clocks": [60000, 60000, 59700, 59000, 59500, 58000, 59000]
}
```

`clocks` is in hundredths of a second, so `59700` means 597 seconds left.

### Reading it as it arrives

The format is called **NDJSON**: one complete JSON object per line. A long list can then be read as it arrives instead of all at once.

The catch is that a network delivers data in chunks that can end anywhere, even halfway through a word. `readNdjson` keeps the unfinished last line until the rest arrives. The tests feed it one byte at a time to prove it.

### The 404 that wasn't about a missing page

The first command-line version of this request failed with `404 Not Found`, even for real players. The cause was in the [API docs](https://lichess.org/api): apps must identify themselves with a `User-Agent` header.

- **From the command line**, you set it yourself: `curl -A "my-app/0.1" …`
- **From a browser**, the browser sends its own, so our code leaves it alone. Lichess's rules for calls from other websites don't list `User-Agent` as a header we may set, so some browsers could block the request if we tried.

### Why this doesn't need a server

Browsers normally stop one website from reading another's data. The other site can allow it with a response header, and Lichess does:

```
access-control-allow-origin: http://localhost:5173
```

This is called **CORS**. Without it, we'd need our own server in the middle.

## 2. Turning moves into positions

Code: [`src/game.ts`](../src/game.ts)

Lichess sends moves, not boards. `Nf3` says a knight went to f3, but not which knight or where from. To know that, you have to replay the game under the rules of chess, which is what the chess.js library does.

After every move we save the board as a **FEN**, one line of text describing the whole position. This is the starting one:

```
rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1
```

Read it from the top of the board down. Lower case is Black, capitals are White, and `8` means eight empty squares. `w` means White moves next. FEN is also what we send to Stockfish.

**Time per move** isn't sent directly. We subtract a player's clock from what it was after their previous move, then add any seconds the game gives back.

## 3. Drawing the board

Code: [`src/Board.tsx`](../src/Board.tsx)

The board is Chessground, the one Lichess uses. It draws, animates and notices taps, but doesn't know the rules. We hand it a FEN, the arrows to draw and, when it's your turn to answer, the list of legal moves from chess.js.

**One board for the whole lesson.** Chessground slides pieces from the old position to the new one. An early version made a new board on every screen, so it kept starting again from the wrong position and pieces shuffled about. Now a lesson keeps one board, and each screen only tells it what to show ([`src/stage.ts`](../src/stage.ts)).

## 4. Remembering your games

Code: [`src/storage.ts`](../src/storage.ts)

Games are kept in `localStorage`, a small store each browser keeps for each website. They stay on your device. "Change player" clears them.

## 5. Asking Stockfish

Code: [`src/engine.ts`](../src/engine.ts)

Stockfish isn't a web service. It's a program, and a version of it has been converted to **WebAssembly**, which browsers can run. The two files are in [`public/engine`](../public/engine). It runs in a **Web Worker**, a background thread, so the screen doesn't freeze while it thinks.

### The conversation

We talk to it in **UCI**, a language of plain text messages that most chess programs understand. `→` is us, `←` is Stockfish:

```
→ uci                              Hello, do you speak UCI?
← uciok                            Yes.
→ isready
← readyok
→ position fen r3k2r/... b - - 0 19    Here is a position.
→ go nodes 30000 movetime 1000     Look at 30,000 positions, or stop after 1 second.
← info depth 9 score cp 50 nodes 5997 pv b1c3 b8c6
← info depth 10 score cp 32 nodes 25009 pv g1f3 b8c6
← bestmove g1f3                    Done.
```

| Part | Meaning |
|---|---|
| `depth 10` | It looked about 10 moves ahead, counting each side's moves separately |
| `score cp 32` | The side to move is ahead by 0.32 of a pawn |
| `score mate 3` | The side to move can force checkmate in 3 |
| `pv g1f3 b8c6` | The best moves it found for both sides, as from-and-to squares |

One trap: the score is from the view of whoever is **to move**, so it flips sign every turn. `parseInfo` converts everything to White's view.

### Asking for more than one move

Normally Stockfish reports only its favourite move. To compare a few, we change a setting called **MultiPV**:

```
→ setoption name MultiPV value 3
→ position fen …
→ go nodes 90000 movetime 2500
← info depth 11 multipv 1 score cp 32 pv f6e4 …      Its first choice
← info depth 11 multipv 2 score cp -95 pv d6c5 …     Its second
← info depth 11 multipv 3 score cp -120 pv e7c8 …    Its third
```

Three moves need more thinking than one, so we allow three times as many nodes. Stockfish answers one question at a time, so `engine.ts` makes any others wait in a queue.

### Which Stockfish?

We use the "lite, single-threaded" build. It's 2 MB instead of about 99 MB, and it works on simple hosting such as GitHub Pages. The faster multi-threaded builds need special server headers that GitHub Pages can't send.

## 6. Finding the moments that mattered

Code: [`src/moments.ts`](../src/moments.ts)

**From score to winning chance.** Losing a knight when the game is even is a disaster. Losing one when you're already two queens ahead hardly matters. Raw scores can't tell those apart, so we use Lichess's formula to turn each score into a winning chance from 0 to 100.

**Two passes.** Every position gets a quick look (8,000 nodes, or 0.3 seconds at most). Only the five most suspicious moves in each game get a careful one (30,000 nodes, or 1 second at most), and the app only talks about moves that had it. The first version did about five times this work and was too slow on a real phone. In a test on ten games, the lighter check caught nearly the same mistakes.

**What counts.** We show up to four moments: moves that cost 15 points or more, plus the costliest mistake from each game you lost. That second rule came from testing on a real loss where no move was bad enough to count, so the app had nothing to say about it.

**Only saying what we know.** "Wins a knight" comes from playing out Stockfish's line and counting the captures until they stop. That way a fair trade isn't called a win. If the line ends mid-exchange, the app doesn't claim anything was won.

**Surviving interruptions.** Phones pause background work, screens lock and people reload pages. Quick results are saved after every position, so the app carries on from there. If Stockfish stops answering, the app starts a fresh copy and continues. Finished games are saved too, so none is checked twice.

## 7. Turning a moment into a lesson

Code: [`src/lesson.ts`](../src/lesson.ts) for the rules, [`src/MomentView.tsx`](../src/MomentView.tsx) for the screens

Each moment asks up to three questions before it tells you anything:

| Step | Question | How the answer is checked |
|---|---|---|
| 1. Scan | What checks and captures did you have? | chess.js lists every legal move. Captures are marked with `x`, checks with `+` or `#`. |
| 2. Choose | What would you play now? | The best move and your original move are already known. For anything else, we ask Stockfish. |
| 3. Reply | What was their best check or capture? | It's the first move of Stockfish's line after your move. Skipped if that move is quiet, or if you've just been shown it. |

**A good answer doesn't have to be the best one.** Any move within 7 points of winning chance counts. Being told you're wrong for a perfectly good move teaches the wrong lesson.

**Choosing your focus.** Each moment is matched to one habit:

| What happened | Habit |
|---|---|
| Your move let them win something, or left a piece in danger | Look at *their* checks and captures |
| You missed a chance to win something worth at least as much | Look at *your* checks and captures |
| Neither | Improve your least active piece |

We add up the winning chances lost under each habit, and the most expensive one becomes your focus.

**Keeping your place.** Every answer is saved as you give it. The current screen is also in the web address (`#moment/2`), which is why the phone's back button works.

## 8. Explaining why

Code: [`src/explain.ts`](../src/explain.ts) for the reasons, [`src/useStory.tsx`](../src/useStory.tsx) for playing them out

Stockfish gives a score and a line of moves. It never says why. The app works that out with facts it can check on the board, so it doesn't have to guess.

**What can be taken?** For every piece, we ask chess.js who attacks it and whether anyone can legally take back. A piece is in danger if nothing protects it, or if something cheaper can take it. Comparing the answer before and after a move gives most of the reasons: "protects your knight on f4", "attacks two things at once", "leaves your pawn with nothing protecting it".

**Telling the story.** "Loses a pawn" is no help if you can't see how. So Stockfish's line is played out one move at a time with a sentence for each. It stops when the captures have settled and the result is clear. If they haven't settled, the app doesn't claim a result.

**"Why not take back?"** Sometimes the best line skips an obvious recapture. The app then plays that recapture, asks Stockfish for the best answer, and tells that story too.

**The piece doing the least.** We count the squares each knight, bishop and rook could move to, the way you would by eye. The lowest count is the piece to improve. A better square has to give it more squares, be safe from capture, and be a move Stockfish agrees with. This is a rule of thumb: a piece with few squares can still be doing an important job, such as guarding your king.

**When there's no simple reason.** Some mistakes only matter many moves later. The app says so instead of inventing a reason, and prefers mistakes it can explain when choosing your key moments.

## 9. "But what if they play this?"

Code: [`src/replies.ts`](../src/replies.ts) for the comparison, [`src/useStory.tsx`](../src/useStory.tsx) for the board

Players often skip a good move because they fear a reply that doesn't actually work. So whenever it's your opponent's turn in a line, you can play a move for them.

1. We ask Stockfish for the best three moves in that position. If yours isn't one of them, we ask about it separately.
2. We compare winning chances. Within 7 points of the best move is "nearly as good". More than that is "worse for them".
3. In a one-sided game, winning chances barely move even when a queen is lost. So a reply that loses at least two more pawns' worth of pieces also counts as worse.
4. For a worse reply, the same rules as section 8 say what's wrong with it and why your best answer works. Then you can play it out.

"Why this move?" uses the same comparison to show your opponent's choices side by side. Results are remembered while you're on that screen, so asking again is instant.

The start of the line is always kept with it. That way "You end up a pawn up" means compared with where the lesson began, not with where you left the main line.

## 10. Finding the good moves that mattered

Code: [`src/highlights.ts`](../src/highlights.ts) for the rules, [`src/HighlightView.tsx`](../src/HighlightView.tsx) for the screens

**What makes a good move matter?** Playing Stockfish's favourite move isn't enough, because most natural moves are. What counts is how much worse the *next best* move was. If that would have cost you 10 points of winning chance or more, finding yours made a real difference.

**Choosing where to look.** Comparing two moves at every position would take too long on a phone. So the app first uses the check it has already done to pick up to eight promising moves per game: ones that win something, save something or answer a slip. Only those get a closer look, using MultiPV from section 5. It leaves out simply taking back a piece, since most people do that anyway. In a test on 82 games, just over half of the moves that mattered most were recaptures.

**Naming the idea.** Each idea is a small rule checked on the board. A few examples:

| Idea | Rule |
|---|---|
| Two threats at once (a fork) | The piece you moved attacks two new things, or one thing with check |
| Winning the piece behind (a skewer) | You give check, the king steps aside, and your piece takes what stood behind it |
| Opening a line | The square you left was between one of your pieces and something it can now win |
| A pawn on the run | No enemy pawn can block or capture it on its way to the end |

A move with no recognised idea isn't shown. A made-up reason would be worse than none.

**What it led to.** This part comes from the game itself, not from Stockfish. The app follows the piece you moved for the next few turns to see what it took, and compares your winning chances before and after. If the advantage slipped away later, it says that too.

**Asking first.** You guess the idea before you see it. The wrong answers are ideas whose rules don't fit the move, and any you could fairly argue for are left out.

## 11. Openings: a loop from your games and back

Code: [`src/openings.ts`](../src/openings.ts) for the rules, [`src/OpeningView.tsx`](../src/OpeningView.tsx) for the screens, [`scripts/openings`](../scripts/openings) for the data

### Where the theory comes from

Lichess has an API for opening statistics, but the part covering players at your level needs a login:

```
GET https://explorer.lichess.ovh/lichess?speeds=rapid&ratings=1000,1200&play=e2e4,e7e5
← 401 Unauthorized
```

So the app carries its own small opening book, `public/openings.json`. Three scripts make it once, on a computer:

1. **What people really play.** Lichess publishes its games for anyone to use. We count the moves in about 140,000 games by players rated 900 to 1300.
2. **What theory says.** Lichess also publishes a list of about 3,900 named openings. The more of them go through a move, the more of a main road it is.
3. **How good each move is.** Stockfish scores every move in the book.

Your phone downloads the finished file once per visit. There's no login and nothing to wait for.

### Finding your slip

We follow your game through the book. The first move that gives away half a pawn or more is the one to fix. Named gambits get more room, because they give something up on purpose. If you play something the book has never seen, the app uses the Stockfish check it already made of your game.

The move it teaches isn't always Stockfish's favourite. Among the sound moves, it picks the one most named openings go through, because that's the one with ideas you can learn and reuse.

### Practising what comes next

Practice starts right after the better move. The app plays your opponent's most common replies, one line each, and asks for your answer. Any sound move is accepted. A line you got wrong comes round once more at the end.

### Closing the loop

One position can be reached by different move orders. So we compare positions, not moves: the board, whose turn it is and who may still castle. When a new game reaches a position you got wrong before, the app checks what you did this time and tells you if you fixed it.

## 12. Putting it online

Code: [`.github/workflows/pages.yml`](../.github/workflows/pages.yml)

The finished app is only files: a page, some JavaScript, Stockfish and the opening book. So it needs somewhere to keep files, not a server that runs code. **GitHub Pages** does that for free.

Each time `main` changes, GitHub starts a clean computer and follows the workflow:

```
push to main ──▶ npm ci ──▶ npm test ──▶ npm run build ──▶ upload dist/ ──▶ live site
                              │
                              └── a failing test stops here, and the old version stays up
```

| Part | Meaning |
|---|---|
| `on: push` to `main` | When to run |
| `npm ci` | Install exactly the versions in `package-lock.json` |
| `permissions` | Read the code and publish the site, nothing more |
| `concurrency` | One update at a time |

The site lives in a folder, `/second-look/`, not at the top of the address. A path like `/engine/…` would look in the wrong place, so `vite.config.ts` sets `base: './'`, which makes every path start from the page itself.

Saved games belong to one address. Progress made on a test address doesn't appear on the live one, so import your games once more there.
