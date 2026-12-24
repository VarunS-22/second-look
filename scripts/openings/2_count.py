"""Step 2: count what gets played in each early position.

Usage: python 2_count.py WORK_FOLDER
"""
import json
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor

import chess
import duckdb

PLIES = 18
WORKERS = 10
NOISE = re.compile(r"\{[^}]*\}?|\d+\.+|[?!]+|\$\d+")
RESULTS = {"1-0", "0-1", "1/2-1/2", "*"}


def key(board):
    """The board, whose turn it is and who may castle: the same key src/openings.ts uses."""
    return " ".join(board.fen().split(" ")[:3])


def count(games):
    counts = defaultdict(Counter)
    known = {}  # most games start the same way, so remember where each start leads
    for text in games:
        moves = [move for move in NOISE.sub(" ", text).split() if move not in RESULTS][:PLIES]
        path, board = "", None
        for i, san in enumerate(moves):
            path += " " + san
            if path not in known:
                try:
                    if board is None:
                        board = chess.Board()
                        for earlier in moves[:i]:
                            board.push_san(earlier)
                    move = board.parse_san(san)
                except ValueError:
                    break
                known[path] = (key(board), move.uci())
            position, uci = known[path]
            if board is not None:
                board.push_uci(uci)
            counts[position][uci] += 1
    return {position: dict(moves) for position, moves in counts.items()}


if __name__ == "__main__":
    work = sys.argv[1]
    games = [row[0] for row in duckdb.execute(f"SELECT moves FROM '{work}/games.parquet'").fetchall()]
    total = defaultdict(Counter)
    with ProcessPoolExecutor(WORKERS) as pool:
        for part in pool.map(count, [games[i::WORKERS] for i in range(WORKERS)]):
            for position, moves in part.items():
                total[position].update(moves)
    common = {position: moves for position, moves in total.items() if sum(moves.values()) >= 20}
    with open(f"{work}/counts.json", "w") as file:
        json.dump(common, file)
    print(len(games), "games,", len(common), "positions")
