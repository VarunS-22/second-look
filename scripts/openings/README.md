# Opening data

These scripts make `public/openings.json`. You only need them to refresh the data, not to run the app.

```sh
pip install chess duckdb
python 1_fetch.py ../../data/openings
python 2_count.py ../../data/openings
python 3_build.py ../../data/openings path/to/stockfish ../../public/openings.json
```

| Source | Used for | Licence |
|---|---|---|
| [Lichess games, September 2025](https://huggingface.co/datasets/Lichess/standard-chess-games) | What players rated 900 to 1300 really play | CC0 |
| [Lichess chess-openings](https://github.com/lichess-org/chess-openings) | Opening names and known lines | CC0 |
| [Stockfish](https://stockfishchess.org) | How good each move is | GPL-3.0 |

Player names are never read or stored.
