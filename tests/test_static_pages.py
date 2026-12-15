"""Static state pages, sitemap, robots.txt and llms.txt (pipeline/static_pages.py)."""
import json
import pathlib
import re
import sys
import subprocess
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import static_pages as sp  # noqa: E402

SITE = ROOT / "site"
TRICKY = 'St. Mary\'s & "Ascension" Hôpital'


def rec(ccn, name, st, city="Town", cmi43=1.8, cmi44=1.7, bills=1000, rate=6000.0):
    return {"ccn": ccn, "name": name, "city": city, "st": st, "bills": bills, "cmi43": cmi43, "cmi44": cmi44, "rate": rate}


FIXTURE = [
    rec("490002", "Zeta Hospital", "VA"),
    rec("490001", TRICKY, "VA"),
    rec("050001", "Null Figure Medical", "CA", cmi43=None, cmi44=None),
]


class Table(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell, self.links, self.ths = [], None, None, [], []
        self.captions, self.ld, self._ld = 0, [], False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "tr":
            self.row = []
        elif tag in ("td", "th"):
            self.cell = ""
            if tag == "th":
                self.ths.append(a.get("scope"))
        elif tag == "caption":
            self.captions += 1
        elif tag == "a" and self.cell is not None:
            self.links.append(a["href"])
        elif tag == "script" and a.get("type") == "application/ld+json":
            self._ld = True
            self.ld.append("")

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self.row is not None:
            self.row.append(self.cell)
            self.cell = None
        elif tag == "tr":
            self.rows.append(self.row)
            self.row = None
        elif tag == "script":
            self._ld = False

    def handle_data(self, d):
        if self.cell is not None:
            self.cell += d
        if self._ld:
            self.ld[-1] += d


def parse(path):
    t = Table()
    t.feed(path.read_text(encoding="utf-8"))
    return t


@pytest.fixture()
def built(tmp_path):
    paths = sp.write_state_pages(FIXTURE, tmp_path)
    sp.write_sitemap(paths, tmp_path)
    sp.write_robots(tmp_path)
    sp.write_llms(tmp_path, FIXTURE, paths)
    return tmp_path, paths


def test_two_state_pages_plus_index(built):
    out, paths = built
    assert sorted(p.relative_to(out).as_posix() for p in out.rglob("index.html")) == [
        "state/ca/index.html", "state/index.html", "state/va/index.html"]
    assert paths == ["/state", "/state/ca", "/state/va"]


def test_rows_sorted_by_name_and_linked(built):
    out, _ = built
    t = parse(out / "state/va/index.html")
    body = t.rows[1:]
    assert [r[1] for r in body] == [TRICKY, "Zeta Hospital"]
    assert t.links == ["/?h=490001", "/?h=490002"]
    assert t.ths.count("col") == len(t.rows[0]) == 7 and t.captions == 1


def test_names_are_escaped(built):
    out, _ = built
    raw = (out / "state/va/index.html").read_text(encoding="utf-8")
    assert "St. Mary&#x27;s &amp; &quot;Ascension&quot; Hôpital" in raw
    assert TRICKY not in raw


def test_null_headline_shows_the_sites_mark(built):
    out, _ = built
    t = parse(out / "state/ca/index.html")
    assert t.rows[1][3:] == ["n/a"] * 4
    text = (out / "state/ca/index.html").read_text(encoding="utf-8")
    assert not re.search(r"NaN|undefined|None|Infinity", text)


def test_dataset_ld_json_parses_and_escapes(built):
    out, _ = built
    for f in ("state/va/index.html", "state/index.html"):
        blocks = parse(out / f).ld
        assert len(blocks) == 1
        d = json.loads(blocks[0])
        assert d["@type"] == "Dataset" and d["isBasedOn"] == sp.SOURCE_URL and d["temporalCoverage"]
        assert d["distribution"][0]["contentUrl"].startswith(sp.SITE_URL)
        assert "<" not in blocks[0] and "&" not in blocks[0]


def test_ld_json_escapes_markup():
    s = sp.ld_json({"name": '</script><b>&"'})
    assert "<" not in s and ">" not in s and "&" not in s
    assert json.loads(s)["name"] == '</script><b>&"'


def test_canonical_is_own_url(built):
    out, _ = built
    assert f'<link rel="canonical" href="{sp.SITE_URL}/state/va">' in (out / "state/va/index.html").read_text(encoding="utf-8")


def test_sitemap_lists_home_index_and_every_state(built):
    out, _ = built
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    locs = [e.text for e in ET.parse(out / "sitemap.xml").getroot().findall("s:url/s:loc", ns)]
    assert locs == [sp.SITE_URL + p for p in ("/", "/state", "/state/ca", "/state/va")]


def test_robots_is_exact(built):
    out, _ = built
    assert (out / "robots.txt").read_text() == (
        "User-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /\n\n"
        f"Sitemap: {sp.SITE_URL}/sitemap.xml\n")


def test_build_twice_is_byte_identical(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    for d in (a, b):
        sp.write_all(FIXTURE, d)
    fa = sorted(p.relative_to(a) for p in a.rglob("*") if p.is_file())
    assert fa == sorted(p.relative_to(b) for p in b.rglob("*") if p.is_file()) and len(fa) == 6
    for f in fa:
        assert (a / f).read_bytes() == (b / f).read_bytes(), f


def test_skips_hospitals_with_no_state():
    assert sp.group_by_state([rec("999999", "Nowhere", "")]) == {}


# headline values for three real hospitals, derived with site/js/fmt.js + money.js (cmi, pct(ratio), totalSay(stake))
@pytest.mark.parametrize("ccn,expected", [
    ("010001", ["1.8522", "1.8481", "−0.22%", "about −$130,000"]),
    ("220071", ["2.7548", "2.7713", "+0.60%", "about $2 million"]),
    ("370100", ["0.9630", "0.9523", "−1.11%", "about −$12,000"]),
])
def test_headline_matches_report_js(ccn, expected):
    h = next(h for h in sp.load_hospitals() if h["ccn"] == ccn)
    assert sp.headline(h) == expected


def test_formatters_round_halves_up_like_js():
    assert sp.usd(2.5e6) == "$2.5 million" and sp.usd(2e6) == "$2 million" and sp.usd(305) == "$310"
    assert sp.total_say(0) == "$0" and sp.total_say(-49.9) == "under $50"
    assert sp.pct(-0.00001) == "0.00%"


# the committed output matches the committed data, and every llms.txt link resolves in site/
def site_file(url):
    path = url.removeprefix(sp.SITE_URL).split("?")[0].split("#")[0]
    path = path.rstrip("/") or "/"
    cands = [SITE / "index.html"] if path == "/" else [SITE / path.lstrip("/"), SITE / (path.lstrip("/") + ".html"),
                                                      SITE / path.lstrip("/") / "index.html"]
    return next((c for c in cands if c.is_file()), None)


def test_committed_output_is_current(tmp_path):
    sp.write_all(None, tmp_path)
    fresh = sorted(f.relative_to(tmp_path) for f in tmp_path.rglob("*") if f.is_file())
    assert len(fresh) > 50
    for f in fresh:
        assert (tmp_path / f).read_bytes() == (SITE / f).read_bytes(), f"{f} is stale: run python3 -I pipeline/static_pages.py"
    committed = {f.relative_to(SITE) for f in [SITE / "robots.txt", SITE / "sitemap.xml", SITE / "llms.txt", *(SITE / "state").rglob("*.html")]}
    assert committed == set(fresh), "committed state/ files differ from the generated set"


def test_llms_txt_shape_and_links_resolve():
    text = (SITE / "llms.txt").read_text(encoding="utf-8")
    assert text.startswith("# Reweighted\n\n> ")
    assert "How to cite: Reweighted, Dalton Haslam, MD, MBA, https://reweighted.vercel.app/, data FY2027" in text
    assert "not affiliated with CMS" in text
    links = re.findall(r"^- \[[^\]]+\]\((https?://[^)]+)\)", text, re.M)
    local = [u for u in links if u.startswith(sp.SITE_URL)]
    assert len(local) > 50
    for u in local:
        assert site_file(u), "llms.txt links to a missing page: " + u


def test_sitemap_urls_resolve():
    for loc in re.findall(r"<loc>([^<]+)</loc>", (SITE / "sitemap.xml").read_text()):
        assert site_file(loc), loc


def test_index_json_ld_parses():
    t = parse(SITE / "index.html")
    assert len(t.ld) == 1
    g = json.loads(t.ld[0])["@graph"]
    assert {n["@type"] for n in g} == {"WebSite", "Dataset"}
    assert next(n for n in g if n["@type"] == "WebSite")["creator"]["name"] == "Dalton Haslam"


def test_every_footer_carries_the_disclaimer():
    pages = [SITE / "index.html", SITE / "404.html", *sorted((SITE / "state").rglob("index.html"))]
    assert len(pages) > 50
    for f in pages:
        assert sp.DISCLAIMER in f.read_text(encoding="utf-8"), f"{f} footer is missing the disclaimer"
    assert sp.DISCLAIMER in (SITE / "llms.txt").read_text(encoding="utf-8")


def test_stake_matches_money_js_for_every_hospital():
    """static_pages.stake mirrors site/js/money.js stake: same factors, same rounding, for every hospital."""
    out = subprocess.run(["node", str(pathlib.Path(__file__).parent / "stake_check.mjs")], check=True, capture_output=True, text=True)
    js = json.loads(out.stdout)
    hs = sp.load_hospitals()
    assert len(hs) == len(js) > 3000
    for h in hs:
        mine, theirs = sp.stake(h), js[h["ccn"]]
        assert (mine is None) == (theirs is None), h["ccn"]
        assert mine is None or abs(mine - theirs) < 1e-6, h["ccn"]
