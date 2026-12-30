#!/usr/bin/env python3
"""Turn the subreddit CSV export into the compact JSON the site loads.

Usage: python3 scripts/build_data.py path/to/reddit_map_full.csv

Adult communities are left out. The CSV's own `likely_nsfw` flag misses some,
so a community is also dropped when its name is plainly adult or when at least
half of its related communities are flagged.
"""
import csv
import json
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "data" / "map.json"
TINTS = 7
CELL = 250  # map units; regions sharing or touching a cell count as neighbours

ADULT_NAME = re.compile(
    r"nsfw|porn|xxx|r34|rule34|hentai|gonewild|gone_wild|nude|naked|hotwi[fv]e|cuckold|slut|whore|milf"
    r"|titties|boobs|pussy|dildo|fetish|bdsm|femdom|findom|onlyfans|hookup|swinger|blowjob|gangbang"
    r"|incest|bestiality|beastiality|rape(?!seed)(?:_|kink|fantas|play)|lewd|horny|masturbat|cumshot|creampie"
    r"|^loli(?!ta)|lolicon|^shota(?!s)|teens?in(?!dia)|SFW6teen|teensmeet|teengirlsmeet|teendat|teen.?dating|teenindiasingles"
    r"|teenfemboy|young_and_teens|howolddoilookteen|ratemeteen|ratemeforteens|truerateteen|pedo(?!philesfuck)"
    r"|bbw(?!candles)|nudis|nudity|kinkster|kinklink|kinkylink|kinky.*pervert|camkink|hotties|hottest(?!100)|thots?(?:$|spot|facts)|fuckbudd"
    r"|fuckfriend|fuckfinder|facefuck|analfuck|throatfuck|gettingfucked|fuckmale|fuckedby|suck_fuck|fuck_your_wife|bottlefuck|fuck_me_in"
    r"|dick_?pics|dickrate|mandingo|slatindick|asiandicks|swhitechicks|dickworship|dicksuck|suckmydick|willsuckdick|greekdick|bigcock"
    r"|\dDicks$|gayaffairs|onlineaffair|onlineonlyaffair|affaironline|utahaffair|dakotaaffair|knoxvilleaffair|laffaires|affairchat"
    r"|publicexposed|instantfucking|bustyasian|blindnbusty|ravebooty|bdsm|tayhotrish|hotpicswomen|hotinstagram|instagramhot"
    r"|personals|r4r|freeuse|jailbait|voyeur|upskirt|redlight|camgirl|wife_?swap|GW$|_gw|escorts?$",
    re.I,
)
# Harmless names the pattern above would otherwise catch.
ALLOWED_NAME = re.compile(
    r"^(pornfree|nofap|incestsurvivors|stoprape|rapecounseling|anime_titties|xxxtentacion|xxxholic|tappedoutu?"
    r"|simpsonstappedoutmod|bfdir342|redlighttherapy|bestredlighttherapy|redlighthollandtrip|personalstatement"
    r"|personalscales|cbbworld|nudisco|quittingfindom|antipedophilemovement|pedophilevictims|republicanpedophiles)$",
    re.I,
)


def load(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["related"] = [s.strip() for s in r["related_subreddits"].split(";") if s.strip()]
    return rows


def drop_adult(rows):
    flagged = {r["subreddit"] for r in rows if r["likely_nsfw"] == "yes"}
    named, linked = set(), set()
    for r in rows:
        name = r["subreddit"]
        if name in flagged:
            continue
        if ADULT_NAME.search(name) and not ALLOWED_NAME.search(name):
            named.add(name)
        elif r["related"] and sum(s in flagged for s in r["related"]) * 2 >= len(r["related"]):
            linked.add(name)
    print(f"dropped: {len(flagged)} flagged, {len(named)} by name, {len(linked)} by neighbours")
    out = flagged | named | linked
    return [r for r in rows if r["subreddit"] not in out]


def pick_tints(rows, region_of, count):
    """Greedy map colouring, so touching regions get different tints."""
    cells = defaultdict(set)
    for r, g in zip(rows, region_of):
        cells[int(float(r["x"])) // CELL, int(float(r["y"])) // CELL].add(g)
    touching = [Counter() for _ in range(count)]
    for (cx, cy), here in cells.items():
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for a in here:
                    for b in cells.get((cx + dx, cy + dy), ()):
                        if a != b:
                            touching[a][b] += 1
    tint = [None] * count
    used = Counter()
    for g in sorted(range(count), key=lambda g: -len(touching[g])):
        cost = Counter()
        for other, weight in touching[g].items():
            if tint[other] is not None:
                cost[tint[other]] += weight
        tint[g] = min(range(TINTS), key=lambda t: (cost[t], used[t]))
        used[tint[g]] += 1
    return tint


def main(path):
    rows = drop_adult(load(path))
    rows.sort(key=lambda r: (-float(r["map_size"]), -int(r["connections"]), r["subreddit"].lower()))
    index = {r["subreddit"]: i for i, r in enumerate(rows)}

    members = defaultdict(list)
    for i, r in enumerate(rows):
        members[r["region"]].append(i)
    order = sorted(members, key=lambda g: -len(members[g]))
    region_id = {g: k for k, g in enumerate(order)}
    region_of = [region_id[r["region"]] for r in rows]
    tint = pick_tints(rows, region_of, len(order))

    regions = []
    for k, g in enumerate(order):
        ids = members[g]
        # The export has no real name for these; call them after their biggest community.
        name = f"Around r/{rows[ids[0]]['subreddit']}" if g.startswith("Unnamed") else g
        x = round(statistics.median(float(rows[i]["x"]) for i in ids))
        y = round(statistics.median(float(rows[i]["y"]) for i in ids))
        regions.append([name, x, y, len(ids), tint[k]])

    data = {
        "names": " ".join(r["subreddit"] for r in rows),
        "x": [int(float(r["x"])) for r in rows],
        "y": [int(float(r["y"])) for r in rows],
        "size": [int(float(r["map_size"])) for r in rows],
        "region": region_of,
        "regions": regions,
        # Kept in the CSV's order.
        "related": [[index[s] for s in r["related"] if s in index and s != r["subreddit"]] for r in rows],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"kept: {len(rows)} communities, {len(regions)} regions, "
          f"{sum(map(len, data['related']))} links, {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
