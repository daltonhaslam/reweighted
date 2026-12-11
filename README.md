# Reweighted

The FY2027 MS-DRG weight reset, hospital by hospital. On October 1, 2026 CMS replaced the MS-DRG relative
weights and geometric mean lengths of stay. For any hospital, Reweighted shows how CMS's FY2027 update moves its
case mix index on the same claims, what that is worth in base-rate dollars, which DRGs moved it, and what each
severity step is worth now. Readers can also paste their own DRG volumes and price them under both tables in the
browser; nothing is sent anywhere.

- Each hospital's headline is CMS's own figure from the FY2027 IPPS final rule impact file: FY2025 claims grouped
  and priced under grouper v43 and v44, so it includes grouper changes as well as the new weights.
- The page: the first screen (headline, the DRGs that moved it, severity steps), severity ladders, "October after
  October" (this reset against last year's), "Across the country" (every hospital's change against its CMI), the
  paste box, every MS-DRG under both tables, and sources and limits.
- DRG detail comes from Medicare Inpatient Hospitals by Provider and Service, CY2024, repriced under FY2026 and
  FY2027 Table 5, with a grade for how well it explains CMS's figure.
- Static site in `site/`: plain HTML, CSS and ES modules, no build step, no third-party requests. Vercel serves
  `site/` as is; the Content Security Policy in `vercel.json` allows nothing off the site's own origin, so no
  inline scripts and no external fonts.

## Run it

```sh
npm install   # once: playwright-core (for the tests and screenshots) and the font packages
npm start     # serves site/ at http://localhost:4327
```

If port 4327 is taken, serve `site/` on any other port: `python3 -m http.server 4400 --directory site`.

## Test it

```sh
npm test
```

This runs, in order: the pipeline tests (`python3 -m pytest`: Table 5 against CMS for every DRG, the public
mix against the impact file, last year's reset, the tilt), the module tests (`node --test tests/*.test.mjs`: the arithmetic and
copy the browser prints), and the browser checks (`node tests/ui.mjs`, in the installed Chrome through
playwright-core, on a static server of its own). `node tests/ui.mjs <words>` runs only the checks whose names
contain those words.

## Rebuild the data

```sh
python3 pipeline/fetch.py    # downloads the CMS files into data/raw/ (gitignored)
python3 pipeline/build.py    # writes site/data/
npm test
```

`pipeline/sources.py` lists every file the site is built from. `fetch.py` logs each one's URL, retrieval date
and SHA-256 in `data/SOURCES.md` and `data/sources.lock.json`, and stops if a file no longer matches its hash
(`--refresh` accepts a deliberate CMS re-issue).

## Annual refresh

The site is built for one rule year. Each new IPPS final rule (August, effective October 1) means:

1. **Sources.** New Table 5, impact file, case mix index file, AOR/BOR file and Tables 1A-1E URLs in
   `pipeline/sources.py`, plus the newest Medicare Inpatient Hospitals by Provider and Service files when
   data.cms.gov publishes them. Then fetch and build.
2. **Field names.** Fiscal years live in field names: `w26`/`w27` and `g26`/`g27` (Table 5 weights and GMLOS),
   `cmi43`/`cmi44` (grouper versions in the impact file), `p26`/`p27`, `tot24`/`vis24` (the public-file year).
   Rename them through the pipeline and `site/js/`.
3. **DRG families.** The restructured families in `pipeline/build.py` (`POOLS_V44`, `SPINE_V41`, `SUCCESSOR`) are
   curated by hand from each rule's MS-DRG changes; the build stops if a deleted or new DRG is not assigned to a
   family.
4. **Constants.** `FY_FROM` and `FY_TO` in `site/js/config.js` label the two tables in the estimate notes; the
   public file's year and floor are `PUB_FILE` and `PUB_FLOOR` in `site/js/parts.js`. Other year labels in the
   generated text are literal: search `site/js/` for `FY20` and `CY20`. `TILT_MIN_CASES` in `pipeline/build.py`
   (the fewest Medicare cases a hospital needs to count toward the fitted line) is written to `national.json`
   (`tilt.min_cases`), and the page reads it from there.
5. **Static copy.** Text in `site/index.html` is literal and is edited by hand: the section introductions, the
   Sources and limits section (its file links and retrieval date), the `<title>` and the social-card meta tags,
   including the image alt text, which quotes the national figures.
6. **Test values.** The expected figures are pinned in `tests/test_pipeline.py`, `tests/*.test.mjs` and
   `tests/ui.mjs` (the example hospitals, the national counts and median, the tilt's pivot, the sample paste mix).
   Re-derive each one from the new files rather than copying what the page prints.
7. **The social card.** Re-render `site/og.png` (below) and check the image's alt text against it.

The site's name and address live in `site/js/config.js` (plus the `<title>` and meta tags in `site/index.html`
and the header of `site/404.html`).

## Social card

`site/og.png` (1200 x 630) is rendered from `tools/og.html`: the national median, the count of hospitals that come
out lower and a simplified version of the "Across the country" scatter, all read from `site/data/`. No hospital is
named on it. It loads `../site/`, so it needs the repo root served (`npm start` serves only `site/`). From the repo
root:

```sh
python3 -m http.server 4328
node tools/shot.mjs http://localhost:4328/tools/og.html site/og.png 1200 630 --wait=1500
```

## Fonts

Spectral (headings) and Karla (text), self-hosted from `@fontsource/spectral` and `@fontsource-variable/karla`
by `node tools/fonts.mjs`, which names the copies. `/fonts/*` is cached for a year as immutable, so a changed font file needs a new name:
bump the `-v1` suffix in `tools/fonts.mjs` and update `site/css/site.css`, the preloads in `site/index.html` and `site/404.html`, and
`site/fonts/LICENSE.txt`.

## License

MIT (see `LICENSE`), which covers the code. The data is public CMS data.
