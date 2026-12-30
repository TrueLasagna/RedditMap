# RedditMap

Write a subreddit and see it as a bubble, joined by lines to its most related subreddits. Click any bubble to move to that one.

It is a static page plus one small Vercel function. There is no build step and there are no dependencies.

- `public/app.js`: search box, bubble layout, zoom and shareable URLs (`/?r=geography`)
- `api/members.mjs`: looks up member counts on Reddit
- `public/data/subreddits.json`: generated data
- `scripts/build_data.py`: makes that file from the CSV export

## Run it

```bash
python3 -m http.server 3000 --directory public
```

This serves the page without member counts; those need the Vercel function. Test the function with:

```bash
node --test
```

## Member counts

Set these environment variables in the Vercel project, then deploy. Without them the site works and shows connections instead.

- `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`: from a Reddit app
- `REDDIT_USER_AGENT` (optional): Reddit asks for the form `web:redditmap:1.0 (by /u/yourname)`

## Rebuild the data

```bash
python3 scripts/build_data.py path/to/reddit_map_full.csv
```

The CSV is not in the repository. The script leaves out 18+ communities: those flagged in the CSV, those with plainly adult names, and those where at least half of the related communities are flagged.

Not affiliated with Reddit. Font: Outfit, under the SIL Open Font License.
