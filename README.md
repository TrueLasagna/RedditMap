# RedditMap

Find subreddits from the ones you already like. Search for one to see its closest neighbours on a map, or combine up to six to find what they share.

It is a static site: no build step, no server, no dependencies.

- `public/app.js`: search, recommendations, results panel, shareable URLs (`/?r=woodworking+boardgames`)
- `public/map.js`: the map (WebGL2 land and dots, 2D canvas labels and routes)
- `public/data/map.json`: generated data
- `scripts/build_data.py`: makes `map.json` from the CSV export

## Run it

```bash
python3 -m http.server 3000 --directory public
```

## Rebuild the data

```bash
python3 scripts/build_data.py path/to/reddit_map_full.csv
```

The CSV is not in the repository. The script leaves out 18+ communities: those flagged in the CSV, those with plainly adult names, and those where at least half of the related communities are flagged.

Not affiliated with Reddit. Fonts: Overpass and Alegreya, both under the SIL Open Font License.
