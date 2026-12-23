# Second Look

A chess coach that teaches from your own Lichess games.

Most game reviews tell you *what* went wrong. Second Look is being built to teach you *what to look for next time*, using positions you have already played.

## The idea

1. Play two games on Lichess.
2. Work through the moments that mattered, finding the checks and captures yourself before seeing an answer.
3. Leave with one thing to focus on.
4. Play two more games, then see whether you used it.

It only works with finished games. It never helps during a live one.

## What works today

- Import standard games from Lichess with just a username
- Find the moments that mattered most in your two newest games, using Stockfish on your own device
- See each one as a question first, then what went wrong and what was better
- Step through each game with clocks and the time spent on every move
- Load older games, and pick up where you left off in the same browser

## What's next

- [ ] Answer by tapping the board: guided questions and one focus per session
- [ ] A first opening lesson: the Ponziani
- [ ] Check the focus against your next two games

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the tests, and `npm run build` makes the version you would put online.

## How it's built

React and TypeScript, with no server: your browser talks to Lichess directly, Stockfish runs on your device, and your games are saved only in that browser. [How it works](docs/how-it-works.md) walks through each connection with real requests and responses.

| File | Job |
|---|---|
| `src/lichess.ts` | Fetches games from Lichess |
| `src/game.ts` | Replays moves into board positions |
| `src/engine.ts` | Sends positions to Stockfish and reads its answers |
| `src/moments.ts` | Decides which moves mattered and what to say about them |
| `src/storage.ts` | Saves games in the browser |
| `src/Board.tsx` | Draws the board |
| `src/KeyMoments.tsx`, `src/GameView.tsx`, `src/App.tsx` | The screens |

## Credits and licence

Built with [Chessground](https://github.com/lichess-org/chessground) (Lichess's board), [Stockfish.js](https://github.com/nmrugg/stockfish.js), [chess.js](https://github.com/jhlywa/chess.js) and the [Lichess API](https://lichess.org/api). Not affiliated with Lichess.

Licensed under [GPL-3.0-or-later](LICENSE), as Chessground and Stockfish are.
