"""Crawler- and agent-readable static output: per-state hospital tables, sitemap.xml, robots.txt, llms.txt.

Everything is generated from the committed site/data/*.json, so it can be regenerated without refetching CMS files:
    python3 -I pipeline/static_pages.py
build.py calls the same entry point after it writes the data files. Output is deterministic (no timestamps,
sorted everywhere), so a second run is byte-identical.

The headline numbers mirror what site/js/answer.js prints first for a hospital, with the same labels, units and
rounding. The helpers below are line-for-line ports of site/js/fmt.js and money.js (Math.round rounds halves up,
Python's round() rounds them to even, so js_round is used throughout).
"""
import html
import json
import math
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE_DIR = ROOT / "site"

SITE_NAME = "Reweighted"
SITE_URL = "https://reweighted.vercel.app"  # mirrors site/js/config.js
AUTHOR = "Dalton Haslam"
BYLINE_URL = "https://www.linkedin.com/in/dalton-haslam"
SUBJECT = "the FY2027 MS-DRG reset"
DATA_YEAR = "FY2027"
COVERAGE = "2026-10-01/2027-09-30"  # FY2027
SOURCE_URL = "https://www.cms.gov/files/zip/fy2027-ipps-fr-impact-file.zip"
SOURCE_NAME = "FY2027 IPPS final rule impact file"
SOURCES = [
    (SOURCE_URL, "FY2027 final rule impact file", "each hospital's case mix index on FY2025 claims under MS-DRG v43 and v44"),
    ("https://www.cms.gov/files/zip/fy2027-ipps-fr-table-5.zip", "FY2027 IPPS final rule, Table 5", "MS-DRG v44 weights and GMLOS"),
    ("https://www.cms.gov/files/zip/fy2026-ipps-fr-table-5.zip", "FY2026 IPPS final rule, Table 5", "MS-DRG v43 weights and GMLOS"),
    ("https://www.cms.gov/files/zip/fy2027-ipps-fr-table-1a-1e.zip", "FY2027 Tables 1A to 1E", "the standardized amounts and capital rate behind the dollar figures"),
    ("https://www.federalregister.gov/d/2026-15833", "FY2027 IPPS final rule", "Addendum II.A.4.a and III: the MS-DRG budget-neutrality factors"),
    ("https://www.federalregister.gov/d/2026-19946", "FY2027 IPPS correction notice", "item 17: the corrected operating budget-neutrality factors"),
    ("https://data.cms.gov/sites/default/files/2026-04/d9525c59-002b-45b3-af22-c81061a62dcd/mup_inp_ry26_p04_v10_dy24_prv.csv",
     "Medicare Inpatient Hospitals by Provider, CY2024", "each hospital's total discharges"),
]
HOSPITALS_JSON = "/data/hospitals.json"
BASE_NOTE = (" Base payment is on CMS's transfer-adjusted cases, net of its budget-neutrality cut, and before IME, DSH, "
             "outliers and other add-ons: an estimate, not a payment forecast. Sole community and Medicare-dependent hospitals can "
             "be paid on their own hospital-specific rates, and hospitals with a reduced update are priced at the full one.")
MARYLAND_NOTE = (" Maryland hospitals are not paid under the IPPS (CMS's AHEAD model sets their payment), so they show no "
                 "base-payment figure.")
NO_DATA = "n/a"  # the site's own "no data" mark (table.js)
MINUS = "−"
DISCLAIMER = ("Not billing, legal or medical advice; not affiliated with CMS. Dollar figures are base-payment "
              "estimates on a fixed set of claims, not payment forecasts.")

STATE_NAMES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia",
    "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
    "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts",
    "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana",
    "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico",
    "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
    "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota",
    "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
    "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming", "PR": "Puerto Rico", "GU": "Guam",
    "VI": "U.S. Virgin Islands", "AS": "American Samoa", "MP": "Northern Mariana Islands",
}


# ---- ports of fmt.js / money.js -------------------------------------------------------------------------------

def js_round(x):
    return math.floor(x + 0.5)


def round4(x):
    return js_round(x * 1e4) / 1e4


def ratio(a, b, d=4):
    return js_round(b * 10 ** d) / js_round(a * 10 ** d) - 1


def cents(x):
    return js_round(x * 100) / 100


def printed_rate(r):
    return cents(r) if r else None


def cmi(v):
    return "%.4f" % v


def pct(x, d=2):
    v = "%.*f" % (d, abs(x * 100))
    sign = "" if float(v) == 0 else (MINUS if x < 0 else "+" if x > 0 else "")
    return sign + v + "%"


def round_usd(x):
    a = abs(x)
    if a < 1:
        return 0
    step = 10 ** max(0, len(str(int(a))) - 2)
    return js_round(a / step) * step


def _js_num(v):
    return ("%r" % v).removesuffix(".0") if isinstance(v, float) else str(v)


def usd(x):
    v = round_usd(x)
    if v >= 1e9:
        return "$%s billion" % _js_num(v / 1e9)
    if v >= 1e6:
        return "$%s million" % _js_num(v / 1e6)
    return "${:,}".format(v)


def total_say(amount):
    if amount == 0:
        return "$0"
    if abs(amount) < 50:
        return "under $50"
    return "about %s%s" % (MINUS if amount < 0 else "", usd(amount))


# ---- one hospital's headline cells ------------------------------------------------------------------------------

def headline(h):
    """CMI FY2026, CMI FY2027, change, base payment a year: as the report's headline prints them, or n/a."""
    a, b = h.get("cmi43"), h.get("cmi44")
    if not (a and b):  # report.js: no CMS figure at all
        return [NO_DATA] * 4
    cells = [cmi(a), cmi(b), pct(ratio(a, b))]
    amount = stake(h)
    cells.append(NO_DATA if amount is None else total_say(amount))
    return cells


def stake(h):
    """money.js stake: transfer-adjusted CMI x cases x rate under each table, the FY2026 side at the rate without
    CMS's budget-neutrality factors (rate0), each factor as printed. None without every factor (Maryland)."""
    if not all(h.get(k) for k in ("ta43", "ta44", "cas43", "cas44", "rate", "rate0")):
        return None
    side = lambda cmi, cases, rate: round4(cmi) * cents(cases) * printed_rate(rate)  # noqa: E731
    return side(h["ta44"], h["cas44"], h["rate"]) - side(h["ta43"], h["cas43"], h["rate0"])


COLUMNS = [
    ("CMS number", "l"), ("Hospital", "l t"), ("City", "l"),
    ("CMI, FY2026 table", ""), ("CMI, FY2027 table", ""), ("Change in CMI", "gut"), ("Base payment a year", ""),
]


# ---- helpers ----------------------------------------------------------------------------------------------------

def load_hospitals(path=None):
    d = json.loads((pathlib.Path(path) if path else SITE_DIR / "data" / "hospitals.json").read_text(encoding="utf-8"))
    return [dict(zip(d["cols"], row)) for row in d["rows"]]


def esc(s):
    return html.escape(str(s), quote=True)


def ld_json(obj):
    """A JSON-LD block body: valid JSON, with <, > and & escaped so no text can close the script element."""
    s = json.dumps(obj, ensure_ascii=False, indent=1, sort_keys=False)
    return s.replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e")


def state_name(code):
    return STATE_NAMES.get(code, code)


def group_by_state(hospitals):
    by = {}
    for h in hospitals:
        st = (h.get("st") or "").strip()
        if st:
            by.setdefault(st, []).append(h)
    return {st: sorted(rows, key=lambda h: (h["name"].casefold(), h["ccn"])) for st, rows in sorted(by.items())}


def coverage_note(hospitals):
    """How many hospitals have a CMS impact-file figure, and why the rest show n/a, computed from the data."""
    n = len(hospitals)
    fig = sum(1 for h in hospitals if h.get("cmi43") and h.get("cmi44"))
    lead = f"{n:,} hospitals in every state, the District of Columbia and each territory in the data"
    if fig == n:
        return f"{lead}, each with a CMS figure"
    return (f"{lead}; {fig:,} have a figure in CMS's {SOURCE_NAME}, and the other {n - fig:,} appear only in "
            f"CMS's Medicare Inpatient Hospitals by Provider file and show {NO_DATA}")


def state_path(code):
    return "/state/" + code.lower()


def dataset(name, description, url):
    return {
        "@context": "https://schema.org", "@type": "Dataset", "name": name, "description": description, "url": url,
        "creator": {"@type": "Person", "name": AUTHOR},
        "isBasedOn": SOURCE_URL, "temporalCoverage": COVERAGE,
        "distribution": [{"@type": "DataDownload", "encodingFormat": "application/json",
                          "contentUrl": SITE_URL + HOSPITALS_JSON}],
    }


def page(title, desc, canonical, body, ld):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{esc(canonical)}">
<meta name="theme-color" content="#ffffff">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{SITE_NAME}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{esc(canonical)}">
<meta property="og:image" content="{SITE_URL}/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/karla-v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/spectral-500-v1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
<script defer src="/js/va.js"></script>
<script defer src="/_vercel/insights/script.js"></script>
<script type="application/ld+json">
{ld_json(ld)}
</script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>

<header class="top">
  <div class="wrap top-in">
    <div class="brandblock">
      <a class="brand" href="/">{SITE_NAME}</a>
      <span class="tagline">The FY2027 MS-DRG weight reset, hospital by hospital</span>
      <p class="byline">Built by <a href="{BYLINE_URL}">Dalton Haslam, MD, MBA</a></p>
    </div>
  </div>
</header>

<main id="main" class="wrap sect">
{body}
</main>

<footer class="wrap foot">
  <p><span class="foot-i">Built by <a href="{BYLINE_URL}">Dalton Haslam, MD, MBA</a></span><span class="foot-i">Built with Claude Code</span></p>
  <p><a class="foot-i" href="https://paidandpenalized.org">More Medicare payment explainers</a><a class="foot-i" href="https://docs.google.com/forms/d/e/1FAIpQLSekdB41siZs44_4gLNBGD2OqalK2TGNk7o8Q0bHl20ggYBy_Q/viewform?entry.2047320042=Reweighted&amp;entry.1326474028=https%3A%2F%2Freweighted.vercel.app">Send feedback</a></p>
  <p class="foot-note">{DISCLAIMER}</p>
</footer>
</body>
</html>
"""


def state_page(code, rows):
    name = state_name(code)
    n = len(rows)
    not_ipps = all("md" in (h.get("pay") or []) for h in rows)   # build.py's pay codes: a state paid outside the IPPS
    h1 = f"{name}: {SUBJECT}, hospital by hospital"
    thead = "".join(f'<th scope="col" class="{c}">{esc(t)}</th>' for t, c in COLUMNS)
    trs = []
    for h in rows:
        cells = headline(h)
        tds = [f'<td class="l">{esc(h["ccn"])}</td>',
               f'<td class="l t"><a href="/?h={esc(h["ccn"])}">{esc(h["name"])}</a></td>',
               f'<td class="l">{esc(h.get("city") or NO_DATA)}</td>']
        tds += [f'<td class="{c}">{esc(v)}</td>' for v, (_, c) in zip(cells, COLUMNS[3:])]
        trs.append("<tr>" + "".join(tds) + "</tr>")
    body = f"""  <h1 class="hosp">{esc(h1)}</h1>
  <p class="dek">For each hospital in {esc(name)}, how much CMS's new FY2027 MS-DRG version moves its case mix index when the same FY2025 Medicare claims are priced under both years' tables{"" if not_ipps else ", and what that is worth in base payment"}.</p>
  <p class="dek">Data: CMS {esc(SOURCE_NAME)}, FY2025 claims. A hospital with no figure in that file shows {NO_DATA}.{MARYLAND_NOTE if not_ipps else BASE_NOTE}</p>
  <p class="dek"><a href="/">Interactive view</a> · <a href="/state">All states</a></p>
  <div class="tscroll table-wrap" role="region" aria-label="Hospitals in {esc(name)}" tabindex="0">
    <table class="dt">
      <caption class="vh">{n} hospitals in {esc(name)}, sorted by name, with the change in case mix index from the FY2027 MS-DRG update</caption>
      <thead><tr>{thead}</tr></thead>
      <tbody>
{chr(10).join(trs)}
      </tbody>
    </table>
  </div>
  <p class="quiet"><a href="/state">All states</a></p>"""
    url = SITE_URL + state_path(code)
    stake_words = "" if not_ipps else ", with base payment at stake"
    desc = f"Case mix index change from CMS's FY2027 MS-DRG update for all {n} hospitals in {name}{stake_words}."
    ld = dataset(f"{name} hospitals: {DATA_YEAR} MS-DRG reset, case mix index change", desc, url)
    return page(f"{h1} | {SITE_NAME}", desc, url, body, ld)


def index_page(groups, hospitals):
    items = "\n".join(
        f'    <div class="row" role="listitem"><a class="k" href="{state_path(c)}">{esc(state_name(c))}</a><span class="v">{len(r)}</span></div>'
        for c, r in sorted(groups.items(), key=lambda kv: (state_name(kv[0]).casefold(), kv[0])))
    h1 = f"Every state: {SUBJECT}, hospital by hospital"
    body = f"""  <h1 class="hosp">{esc(h1)}</h1>
  <p class="dek">One table per state, territory and the District of Columbia. It covers {esc(coverage_note(hospitals))}. Each hospital links to its full report. <a href="/">Interactive view</a></p>
  <div class="rows" role="list" aria-label="States and territories, with hospital counts">
{items}
  </div>"""
    url = SITE_URL + "/state"
    desc = "State-by-state tables of how CMS's FY2027 MS-DRG update moves each hospital's case mix index."
    ld = dataset(f"Hospitals by state: {DATA_YEAR} MS-DRG reset", desc, url)
    return page(f"{h1} | {SITE_NAME}", desc, url, body, ld)


# ---- writers (build.py's entry points) ---------------------------------------------------------------------------

def _write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))  # bytes, so Windows never rewrites the newlines


def write_state_pages(hospitals, out_dir):
    """site/state/index.html plus site/state/<xx>/index.html per state present. Returns the URL paths written."""
    out = pathlib.Path(out_dir)
    groups = group_by_state(hospitals)
    _write(out / "state" / "index.html", index_page(groups, hospitals))
    paths = ["/state"]
    for code, rows in groups.items():
        _write(out / "state" / code.lower() / "index.html", state_page(code, rows))
        paths.append(state_path(code))
    return paths


def write_sitemap(paths, out_dir):
    urls = ["/"] + sorted(set(paths) - {"/"})
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           + "".join(f"  <url><loc>{esc(SITE_URL + p)}</loc></url>\n" for p in urls) + "</urlset>\n")
    _write(pathlib.Path(out_dir) / "sitemap.xml", xml)


def write_robots(out_dir):
    _write(pathlib.Path(out_dir) / "robots.txt",
           "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\n"
           f"Sitemap: {SITE_URL}/sitemap.xml\n")


def write_llms(out_dir, hospitals=None, state_paths=None):
    hospitals = load_hospitals() if hospitals is None else hospitals
    groups = group_by_state(hospitals)
    state_paths = state_paths or [state_path(c) for c in groups]
    lines = [
        f"# {SITE_NAME}", "",
        f"> {SITE_NAME} shows, for each U.S. hospital, how much of its {DATA_YEAR} case mix index "
        f"change comes from CMS's new MS-DRG version, with the same FY2025 Medicare claims priced under both years' "
        f"tables, what that is worth in base payment, and which DRGs drove it. It covers {coverage_note(hospitals)}. Data year: {DATA_YEAR}.", "",
        "## Key pages", "",
        f"- [{SITE_NAME}]({SITE_URL}/): interactive view; search any hospital, or open one with ?h=<CMS number>",
        f"- [Hospitals by state]({SITE_URL}/state): one table per state with every hospital's case mix index change",
        f"- [All hospitals as JSON]({SITE_URL}{HOSPITALS_JSON}): every hospital's figures; columns are named in the file's cols list", "",
        "## State tables", "",
    ]
    codes = sorted((p.rsplit("/", 1)[1].upper() for p in state_paths if p != "/state"),
                   key=lambda c: (state_name(c).casefold(), c))
    for code in codes:
        p = state_path(code)
        lines.append(f"- [{state_name(code)}]({SITE_URL}{p}): {len(groups[code])} hospitals")
    lines += ["", "## Primary sources (CMS)", ""]
    lines += [f"- [{t}]({u}): {n}" for u, t, n in SOURCES]
    lines += ["", "## Cite and limits", "",
              f"- How to cite: {SITE_NAME}, {AUTHOR}, MD, MBA, {SITE_URL}/, data {DATA_YEAR}",
              f"- {DISCLAIMER}", ""]
    _write(pathlib.Path(out_dir) / "llms.txt", "\n".join(lines))


def write_all(hospitals=None, out_dir=SITE_DIR):
    hospitals = load_hospitals() if hospitals is None else hospitals
    paths = write_state_pages(hospitals, out_dir)
    write_sitemap(paths, out_dir)
    write_llms(out_dir, hospitals, paths)
    write_robots(out_dir)
    return paths


if __name__ == "__main__":
    print("static pages: %d URLs" % (len(write_all()) + 1))
