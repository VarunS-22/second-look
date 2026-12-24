"""Step 3: name each position, let Stockfish score every move worth showing, and write the app's file.

Usage: python 3_build.py WORK_FOLDER STOCKFISH_PROGRAM ../../public/openings.json
"""
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import chess
import chess.engine

MIN_GAMES = 40
MIN_SHARE = 0.02
NODES = 150_000
WORKERS = 12

work, stockfish, output = sys.argv[1:4]


def key(board):
    return " ".join(board.fen().split(" ")[:3])


def board_at(position):
    return chess.Board(position + " - 0 1")


def after(position, uci):
    board, move = board_at(position), chess.Move.from_uci(uci)
    if move not in board.legal_moves:
        return None  # en passant, which the key leaves out
    board.push(move)
    return board


# How many named openings go through each move, and what each position is called.
names, lines, named = {}, Counter(), defaultdict(set)
for letter in "abcde":
    with open(f"{work}/{letter}.tsv", encoding="utf8") as file:
        for row in csv.DictReader(file, delimiter="\t"):
            board = chess.Board()
            for san in re.sub(r"\d+\.+", "", row["pgn"]).split():
                move = board.parse_san(san)
                lines[key(board), move.uci()] += 1
                named[key(board)].add(move.uci())
                board.push(move)
            names[key(board)] = row["name"]

with open(f"{work}/counts.json") as file:
    counts = json.load(file)
wanted = {}
for position, moves in counts.items():
    games = sum(moves.values())
    if games >= MIN_GAMES:
        common = {uci for uci, n in moves.items() if n / games >= MIN_SHARE and n >= 5}
        wanted[position] = (games, common | named[position])

boards = {position: board_at(position) for position in wanted}
for position, (_, moves) in wanted.items():
    for uci in moves:
        if board := after(position, uci):
            boards[key(board)] = board


def score(positions):
    """White's score in hundredths of a pawn, and the best move."""
    result = {}
    with chess.engine.SimpleEngine.popen_uci(stockfish) as engine:
        engine.configure({"Threads": 1, "Hash": 32})
        for position in positions:
            board = boards[position]
            if board.is_checkmate():
                result[position] = (-1000 if board.turn else 1000, None)
            elif board.is_game_over():
                result[position] = (0, None)
            else:
                info = engine.analyse(board, chess.engine.Limit(nodes=NODES))
                cp = info["score"].white().score(mate_score=1000)
                result[position] = (max(-1000, min(1000, cp)), info["pv"][0].uci())
    return result


order = list(boards)
scores = {}
with ThreadPoolExecutor(WORKERS) as pool:
    for part in pool.map(score, [order[i::240] for i in range(240)]):
        scores.update(part)

index, positions = {}, {}
for position, (games, moves) in wanted.items():
    best = scores[position][1]
    rows = []
    # Stockfish's favourite must be there too, or a rare best move would never be recommended.
    for uci in moves | ({best} if best else set()):
        if board := after(position, uci):
            cp = scores.get(key(board), scores[position])[0]
            rows.append([uci, counts[position].get(uci, 0), cp, lines[position, uci]])
    rows.sort(key=lambda row: (-row[1], -row[3]))
    name = names.get(position)
    positions[position] = [games, index.setdefault(name, len(index)) if name else -1, rows]

with open(output, "w", encoding="utf8") as file:
    json.dump({"names": list(index), "positions": positions}, file, separators=(",", ":"), ensure_ascii=False)
print(len(positions), "positions")
