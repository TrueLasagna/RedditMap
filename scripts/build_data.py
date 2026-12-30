#!/usr/bin/env python3
"""Turn the subreddit CSV export into the compact JSON the site loads.

Usage: python3 scripts/build_data.py path/to/reddit_map_full.csv

Adult communities are left out. The CSV's own `likely_nsfw` flag misses some,
so a community is also dropped when its name is plainly adult or when at least
half of its related communities are flagged.
"""
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "data" / "subreddits.json"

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


def main(path):
    rows = drop_adult(load(path))
    rows.sort(key=lambda r: (-float(r["map_size"]), -int(r["connections"]), r["subreddit"].lower()))
    index = {r["subreddit"]: i for i, r in enumerate(rows)}

    data = {
        "names": " ".join(r["subreddit"] for r in rows),
        "connections": [int(r["connections"]) for r in rows],
        "size": [int(float(r["map_size"])) for r in rows],
        # Kept in the CSV's order; the site uses it as one part of its ranking.
        "related": [[index[s] for s in r["related"] if s in index and s != r["subreddit"]] for r in rows],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    # Browsers keep the data file, so its address changes whenever its contents do.
    version = hashlib.sha256(OUT.read_bytes()).hexdigest()[:10]
    for page in ("index.html", "app.js"):
        file = OUT.parent.parent / page
        text, n = re.subn(r"subreddits\.json\?v=\w+", f"subreddits.json?v={version}", file.read_text(encoding="utf-8"))
        assert n == 1, f"expected one data link in {page}, found {n}"
        file.write_text(text, encoding="utf-8")
    print(f"kept: {len(rows)} communities, {sum(map(len, data['related']))} links, {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
