# Second Look

A chess coach that teaches from your own Lichess games.

**[Try it](https://varuns-22.github.io/second-look/)** with any Lichess username. It works on phones, and there's nothing to install or sign up for.

| Your last two games | Why a move was better | What you did well | Your opening |
|---|---|---|---|
| ![Home screen listing the moments that mattered, the good moves and the openings](docs/images/home.png) | ![A stronger move drawn on the board, with the reasons in plain words](docs/images/moment.png) | ![A good move that made two threats at once, and the idea behind it](docs/images/good-move.png) | ![The known opening move, how many players choose it, and each side's plan](docs/images/opening.png) |

<sub>The player and opponents shown are made up. The moves come from anonymous games.</sub>

Most game reviews tell you *what* went wrong. Second Look teaches you *what to look for next time*, using positions you have already played.

## The idea

1. Play two games on Lichess.
2. Work through the moments that mattered, finding the checks and captures yourself before seeing an answer.
3. Leave with one thing to focus on.
4. Play two more games, then see whether you used it.

It only works with finished games. It never helps during a live one.

## What works today

- Import standard games from Lichess with just a username
- Find the moments that mattered most in your two newest games, using Stockfish on your own device
- Work through each one on the board: find the checks and captures, choose a move, then spot your opponent's best reply
- See why a move was strong or weak, played out one move at a time in plain words
- Play the reply you were worried about and see whether it really works
- Compare your opponent's best two or three choices at any point
- Learn how to find your least active piece, and what improving it means
- See which of your good moves really mattered, and the bigger idea behind each one
- See where you left known opening theory, then practise what players at your level usually play next
- Find out when you've fixed an opening mistake from an earlier game
- Leave with one habit to focus on for your next two games
- Step through each game with clocks and the time spent on every move
- Load older games, and pick up where you left off in the same browser

## What's next

- [ ] Lessons for openings you haven't played yet
- [ ] Check whether you used your focus in your next two games

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install
npm run dev
```

Then open the address it prints. `npm test` runs the tests, and `npm run build` makes the version that goes online. Every change to `main` is tested and published by [a GitHub workflow](.github/workflows/pages.yml).

## How it's built

React and TypeScript, with no server: your browser talks to Lichess directly, Stockfish runs on your device, and your games are saved only in that browser. [How it works](docs/how-it-works.md) walks through each connection with real requests and responses.

| File | Job |
|---|---|
| `src/lichess.ts` | Fetches games from Lichess |
| `src/game.ts` | Replays moves into board positions |
| `src/engine.ts` | Sends positions to Stockfish and reads its answers |
| `src/moments.ts` | Decides which moves mattered and what to say about them |
| `src/explain.ts` | Works out why a move was strong or weak |
| `src/replies.ts` | Compares what your opponent could play |
| `src/lesson.ts` | The teaching rules: questions, judging answers and choosing a focus |
| `src/highlights.ts` | Finds the good moves that mattered and names the idea behind them |
| `src/openings.ts` | Compares your openings with theory and with other players' games |
| `src/storage.ts` | Saves games in the browser |
| `src/Board.tsx` | Draws the board |
| `src/LessonShell.tsx`, `src/stage.ts`, `src/useStory.tsx`, `src/useEngine.ts` | Shared parts of a lesson: the board, playing out moves, and Stockfish |
| `src/KeyMoments.tsx`, `src/MomentView.tsx`, `src/LearnView.tsx`, `src/HighlightView.tsx`, `src/OpeningView.tsx`, `src/FinishView.tsx`, `src/GameView.tsx`, `src/App.tsx` | The screens |

## Credits and licence

Built with [Chessground](https://github.com/lichess-org/chessground) (Lichess's board), [Stockfish.js](https://github.com/nmrugg/stockfish.js), [chess.js](https://github.com/jhlywa/chess.js), the [Lichess API](https://lichess.org/api) and Lichess's free [games](https://database.lichess.org) and [opening names](https://github.com/lichess-org/chess-openings). Not affiliated with Lichess.

Licensed under [GPL-3.0-or-later](LICENSE), as Chessground and Stockfish are.
