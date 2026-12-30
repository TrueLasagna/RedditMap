# RedditMap

Write a subreddit and see it as a bubble, joined by lines to its most related subreddits. Click any bubble to move to that one.

It is a static site: no build step, no server, no dependencies.

- `public/app.js`: search box, bubble layout, zoom and shareable URLs (`/?r=geography`)
- `public/data/subreddits.json`: generated data
- `scripts/build_data.py`: makes that file from the CSV export

## Run it

```bash
python3 -m http.server 3000 --directory public
```

## Rebuild the data

```bash
python3 scripts/build_data.py path/to/reddit_map_full.csv
```

The CSV is not in the repository. The script leaves out 18+ communities: those flagged in the CSV, those with plainly adult names, and those where at least half of the related communities are flagged.

Not affiliated with Reddit. Font: Outfit, under the SIL Open Font License.
