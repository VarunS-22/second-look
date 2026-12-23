# How it works

This guide grows with the app. Each section covers one connection: what we send, what comes back, and why it's done that way.

```
Lichess  ──games──▶  lichess.ts  ──▶  game.ts  ──positions──▶  Board.tsx
                                        │
                                        └──▶ storage.ts (your browser)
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

Read it from the top of the board down. Lower case is Black, capitals are White, and `8` means eight empty squares. `w` means White moves next. FEN is also what we'll send to Stockfish.

**Time per move** isn't sent directly. We subtract a player's clock from what it was after their previous move, then add any seconds the game gives back.

## 3. Drawing the board

Code: [`src/Board.tsx`](../src/Board.tsx)

The board is Chessground, the one Lichess uses. It draws and animates but doesn't know the rules. We hand it a FEN and the squares to highlight.

## 4. Remembering your games

Code: [`src/storage.ts`](../src/storage.ts)

Games are kept in `localStorage`, a small store each browser keeps for each website. They stay on your device. "Change player" clears them.
