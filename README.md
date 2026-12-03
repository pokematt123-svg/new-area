# New Area

Every day at 9:00 AM Toronto time, New Area picks a random local area somewhere on Earth, such as a village, a neighbourhood, an island, or a valley, and publishes a short page about it.

- **Places** come from Wikipedia. Each one must have a real Wikipedia article about an area, not a business or a building.
- **The write-up** (300 words at most) is condensed from the Wikipedia article and, when there is one, the Wikivoyage travel guide.
- **Photos** come from Wikimedia Commons, which are free to use with credit. Every photo is credited at the bottom of the page.
- **"View on Google Maps"** opens the exact spot in Google Maps.
- **Hosting** is GitHub Pages, and a GitHub Action runs the daily job. Everything is free.

## How it works

```
.github/workflows/daily.yml   runs at 13:02 and 14:02 UTC (covers summer and winter time)
scripts/build.mjs             decides whether it's time, then picks, saves, and renders
scripts/sources.mjs           Wikipedia, Wikivoyage, Wikidata, and Commons lookups
scripts/writeup.mjs           builds the 300-word write-up (optional AI version too)
scripts/render.mjs            writes the HTML pages
site/                         the published website (style.css lives here)
data/days/YYYY-MM-DD.json     one saved file per day, so past days stay the same
```

The script only picks a new area when it's 9:00 AM or later in Toronto and today's area doesn't exist yet. Places that have already appeared are never picked again.

## Setting it up on GitHub

1. Create a new repository on GitHub (for example `new-area`) and upload everything in this folder, including the `.github` folder.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab, choose **Daily area**, and click **Run workflow** (tick "force" to pick today's area right away).
4. Your site will be at `https://<your-username>.github.io/new-area/`.

From then on it updates itself every morning.

## Running it on your computer

You need Node.js 20 or newer.

```
node scripts/build.mjs           # normal daily run
node scripts/build.mjs --force   # pick a new area for today now
node scripts/build.mjs --render  # only rebuild the HTML
```

Then open `site/index.html` in your browser.

## Optional: AI-written text

By default the write-up is assembled from the sources for free. If you'd like smoother prose, add a repository secret called `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions). Claude will then write each day's piece from the same sources, still under 300 words. If anything goes wrong, it falls back to the free version. This costs a small amount per day on your Anthropic account.

## Being polite to Wikipedia

The script makes one request per second and waits whenever Wikipedia asks it to slow down. If you'd like, set `NEW_AREA_CONTACT` to an email or URL so Wikimedia can reach you about the bot.
