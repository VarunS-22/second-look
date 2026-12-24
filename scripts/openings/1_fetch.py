"""Step 1: download games by players rated 900 to 1300, and the list of named openings.

Usage: python 1_fetch.py WORK_FOLDER
Reads one of 62 parts of a month of Lichess games, about 1 GB, and keeps the start of each game we want.
"""
import os
import sys
import urllib.request

import duckdb

AGENT = "second-look-openings/0.1"
GAMES = "https://huggingface.co/datasets/Lichess/standard-chess-games/resolve/main/data/year=2025/month=09/train-00000-of-00062.parquet"
NAMES = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/{}.tsv"

work = sys.argv[1]
os.makedirs(work, exist_ok=True)

for letter in "abcde":
    request = urllib.request.Request(NAMES.format(letter), headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request) as response, open(f"{work}/{letter}.tsv", "wb") as file:
        file.write(response.read())

database = duckdb.connect(config={"custom_user_agent": AGENT})
database.execute("INSTALL httpfs; LOAD httpfs; SET threads = 4")
database.execute(f"""
    COPY (
        SELECT left(movetext, 1300) AS moves FROM read_parquet('{GAMES}')
        WHERE WhiteElo BETWEEN 900 AND 1300 AND BlackElo BETWEEN 900 AND 1300
          AND (Event LIKE '%Rapid%' OR Event LIKE '%Blitz%')
    ) TO '{work}/games.parquet'
""")
print(database.execute(f"SELECT count(*) FROM '{work}/games.parquet'").fetchone()[0], "games")
