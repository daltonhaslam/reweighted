"""Correctness anchors. Run: python3 -m pytest -q"""
import json
import math
import pathlib
import subprocess
import sys
from decimal import Decimal

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import build  # noqa: E402
import cms  # noqa: E402

DATA = ROOT / "site" / "data"
# text file, workbook, sheet. Row counts are CMS's: 772 MS-DRGs in v43, 768 in v44 (each includes 998 and 999).
YEARS = {
    "26": ("t5_fy2026/*.txt", "t5_fy2026/*.xlsx", "FY 2026 Table 5 FR", 772),
    "27": ("t5_fy2027/*CN Table 5.txt", "t5_fy2027/*.xlsx", "FY 2027 Table 5 CN", 768),
}


def dec(v, places):
    if v is None or str(v).strip() in ("", "."):
        return None
    return Decimal(str(v).strip()).quantize(Decimal(1).scaleb(-places))


@pytest.fixture(scope="module")
def drgs():
    return json.loads((DATA / "drgs.json").read_text())


@pytest.fixture(scope="module")
def public_mix():
    return cms.provider_service(cms.raw_csv("prvsvc_2024"))[0]


@pytest.fixture(scope="module")
def hospitals():
    h = json.loads((DATA / "hospitals.json").read_text())
    return [dict(zip(h["cols"], row)) for row in h["rows"]]


@pytest.mark.parametrize("fy", ["26", "27"])
def test_table5_matches_cms_for_every_drg(fy, drgs):
    """Two independent reads of CMS's Table 5 (text file and workbook) and the site's copy all agree."""
    txt_glob, xlsx_glob, sheet, rows = YEARS[fy]
    txt = cms.table5_txt(cms.one(txt_glob))
    xlsx = cms.table5_xlsx(cms.one(xlsx_glob), sheet)
    assert len(txt) == len(xlsx) == rows
    assert set(txt) == set(xlsx)
    checked = 0
    for code, t in txt.items():
        x = xlsx[code]
        assert dec(t["w"], 4) == dec(x["w"], 4), code
        assert dec(t["w_uncapped"], 4) == dec(x["w_uncapped"], 4), code
        assert dec(t["gmlos"], 1) == dec(x["gmlos"], 1), code
        assert dec(t["amlos"], 1) == dec(x["amlos"], 1), code
        if t["w"] == "":
            assert code not in drgs or "w" + fy not in drgs[code] or "est" in drgs[code]
            continue
        site = drgs[code]
        assert dec(site["w" + fy], 4) == dec(x["w"], 4), code
        assert dec(site["g" + fy], 1) == dec(x["gmlos"], 1), code
        assert site.get("est") in (None, "pool27" if fy == "26" else "pool26"), code  # the checked side is CMS's own
        checked += 1
    assert checked == rows - 2  # 998 and 999 carry no weight


def test_capped_weights_sit_at_the_ten_percent_floor(drgs):
    capped = [d for d in drgs.values() if "u27" in d]
    assert capped
    for d in capped:
        if "w26" in d and "est" not in d and float(d["u27"]) < float(d["w27"]):
            assert abs(float(d["w27"]) / float(d["w26"]) - 0.9) < 0.0002


def test_restructured_families_are_closed_sets():
    """The same FY 2025 claims land inside each family under both groupers, within 3%."""
    national = json.loads((DATA / "national.json").read_text())
    for name in build.POOLS_V44:
        p = national["pools"][name]
        assert abs(p["cases44"] / p["cases43"] - 1) < 0.03, name
        assert 0.9 < p["w"] < 1.1


def test_every_public_cell_is_priced(drgs, public_mix):
    for ccn, cells in public_mix.items():
        for code in cells:
            assert code in drgs and "w26" in drgs[code] and "w27" in drgs[code], (ccn, code)


def test_normalization_holds_nationally():
    """CMS normalizes the new weights so the national average case weight is unchanged."""
    national = json.loads((DATA / "national.json").read_text())
    assert abs(national["cmi27"] / national["cmi26"] - 1) < 0.001


def test_public_mix_cmi_against_impact_file(hospitals):
    """FY 2026-weight CMI from the public mix vs CMS's CMI under grouper v43 on FY 2024 claims.

    Suppression removes low-volume DRGs, so gaps are expected; the site shows each one.
    This guards the join and the arithmetic: the middle of the distribution must be close.
    """
    gaps = sorted(h["p26"] / h["anchor"] - 1 for h in hospitals if h["p26"] and h["anchor"])
    assert len(gaps) > 2800
    median = gaps[len(gaps) // 2]
    assert -0.08 < median < 0.0
    within_15 = sum(1 for g in gaps if abs(g) <= 0.15) / len(gaps)
    assert within_15 > 0.85


def test_public_mix_reset_tracks_cms_reset(hospitals):
    """The reset effect from the 2024 public mix should track CMS's own on FY 2025 claims."""
    pairs = [(h["p27"] / h["p26"] - 1, h["cmi44"] / h["cmi43"] - 1)
             for h in hospitals if h["p26"] and h["cmi43"] and h["cmi44"] and (h["bills"] or 0) >= 500]
    # statistics.correlation needs Python 3.10; local is 3.9.
    mx = math.fsum(a for a, _ in pairs) / len(pairs)
    my = math.fsum(b for _, b in pairs) / len(pairs)
    cov = math.fsum((a - mx) * (b - my) for a, b in pairs)
    corr = cov / math.sqrt(math.fsum((a - mx) ** 2 for a, _ in pairs) * math.fsum((b - my) ** 2 for _, b in pairs))
    assert corr > 0.6


def test_summary_matches_a_hand_computation(drgs, hospitals, public_mix):
    h = next(x for x in hospitals if x["ccn"] == "010001")
    cells = public_mix["010001"]
    n = sum(cells.values())
    cmi26 = math.fsum(v * float(drgs[c]["w26"]) for c, v in cells.items()) / n
    assert h["vis24"] == n and abs(h["p26"] - cmi26) < 1e-5


def test_browser_arithmetic_matches_pipeline(hospitals):
    """site/js/calc.js (what the reader's browser runs) reproduces the pipeline for every hospital."""
    out = subprocess.run(["node", str(ROOT / "tests" / "calc_check.mjs")], check=True, capture_output=True, text=True)
    js = json.loads(out.stdout)
    checked = 0
    for h in hospitals:
        if not h["vis24"]:
            continue
        cases, cmi26, cmi27, g26, g27, sum_d = js[h["ccn"]]
        assert cases == h["vis24"]
        assert abs(cmi26 - h["p26"]) < 6e-6 and abs(cmi27 - h["p27"]) < 6e-6
        assert abs(g26 - h["pg26"]) < 6e-5 and abs(g27 - h["pg27"]) < 6e-5
        assert abs(sum_d - (cmi27 - cmi26)) < 1e-9
        checked += 1
    assert checked == sum(1 for h in hospitals if h["vis24"]) > 2500


def test_every_hospital_prefix_has_a_mix_file(hospitals):
    """The browser reads a missing mix file as a failed download, so every CCN prefix needs one, even if empty."""
    files = {f.stem for f in (DATA / "mix").glob("*.json")}
    missing = sorted({h["ccn"][:2] for h in hospitals} - files)
    assert not missing, missing


def test_hospital_names_are_clean_text(hospitals):
    for h in hospitals:
        assert "\u00c2" not in h["name"] and "\ufffd" not in h["name"], h["name"]
        assert h["st"], h["ccn"]
        assert h["name"].strip(), h["ccn"]


def test_paste_parser():
    out = subprocess.run(["node", str(ROOT / "tests" / "parse_check.mjs")], capture_output=True, text=True)
    assert out.returncode == 0, out.stderr


def test_name_casing_repairs():
    assert cms.tidy_name("Ronald Reagan Ucla Medical Center") == "Ronald Reagan UCLA Medical Center"
    assert cms.tidy_name("D W Mcmillan Memorial Hospital") == "D W McMillan Memorial Hospital"
    assert cms.tidy_name("University Of Maryland Medical Center, Llc") == "University of Maryland Medical Center, LLC"
    assert cms.tidy_name("The Queen's Medical Center") == "The Queen's Medical Center"
    assert cms.tidy_name("Hospital De La Concepcion") == "Hospital De La Concepcion"
    assert cms.tidy_name("St Vincent's East") == "St Vincent's East"
    assert cms.tidy_name("University  of Ks Hlth System") == "University of KS Hlth System"
    assert cms.tidy_name("Adventhealth Orlando") == "AdventHealth Orlando"


def test_no_flattened_acronyms_left(hospitals):
    import re
    bad = [h["name"] for h in hospitals if re.search(r"\b(Llc|Ucla|Ucsf|Upmc|Hca|Ssm|Musc|Uab|Lsu)\b", h["name"])]
    assert not bad, bad[:5]


def test_severity_families(drgs):
    assert (drgs["291"]["fam"], drgs["291"]["tier"]) == ("291", "M")
    assert (drgs["292"]["fam"], drgs["292"]["tier"]) == ("291", "C")
    assert (drgs["293"]["fam"], drgs["293"]["tier"]) == ("291", "N")
    assert (drgs["871"]["tier"], drgs["872"]["tier"], drgs["872"]["fam"]) == ("M", "W", "871")
    assert (drgs["469"]["tier"], drgs["470"]["tier"]) == ("M", "W")
    fams = {}
    for c, d in drgs.items():
        if "fam" in d:
            assert "est" not in d, c                      # only DRGs with CMS's own weight in both tables
            fams.setdefault(d["fam"], []).append(d["tier"])
    assert len(fams) > 200
    for fam, tiers in fams.items():
        assert len(tiers) >= 2 and len(set(tiers)) == len(tiers), fam
        assert set(tiers) in ({"M", "C", "N"}, {"M", "W"}, {"X", "N"}, {"M", "C"}, {"C", "N"}), (fam, tiers)


def test_last_year_reset_matches_cms():
    ly = json.loads((DATA / "lastyear.json").read_text())
    assert len(ly) == 3103
    assert sum(1 for a, b, n in ly.values() if b < a) == 2233
    assert ly["370100"] == [0.9569, 0.9481, 161]
    assert ly["220071"][:2] == [2.6735, 2.6769]


def test_tilt_stats_both_years():
    nat = json.loads((DATA / "national.json").read_text())
    assert (nat["tilt"]["fell"], nat["tilt"]["of"], nat["tilt"]["pivot"]) == (2354, 3075, 1.911)
    assert (nat["tilt_last_year"]["fell"], nat["tilt_last_year"]["of"]) == (2233, 3103)
    assert nat["tilt"]["slope"] > 0 and nat["tilt_last_year"]["slope"] > 0
    # the page reads the fit's case floor from here (scatter.js), so the two cannot drift
    assert nat["tilt"]["min_cases"] == nat["tilt_last_year"]["min_cases"] == build.TILT_MIN_CASES


def test_tilt_median_even_count_is_the_mean_of_the_middle_two():
    pairs = [(1.0, 0.9, 200), (1.5, 1.47, 200), (2.0, 2.04, 200), (2.5, 2.75, 200)]   # changes -10%, -2%, +2%, +10%
    assert build.tilt_stats(pairs)["median"] == 0.0


def test_alaska_hawaii_rate_applies_capital_cola_once(hospitals):
    """The impact file's GAF already includes the capital COLA (tie-out 2026-12-14, F3): 020001 is $8,733.60."""
    h = next(x for x in hospitals if x["ccn"] == "020001")
    assert h["rate"] == 8733.60
    imp = cms.impact(cms.one("impact_fy2027/*.xlsx"), "CN", build.IMPACT_COLUMNS)
    rates = cms.table1(cms.one("t1_fy2027/*CN Tables 1A - 1E.txt"))
    for ccn, rec in imp.items():
        if ccn[:2] in ("02", "12"):
            wi, gaf = float(rec["FY 2027 Wage Index"]), float(rec["GAF"])
            t = "hi" if wi > 1 else "lo"
            want = rates["labor_" + t] * wi + rates["nonlabor_" + t] * float(rec["Cost of Living Adjustment"]) + rates["capital"] * gaf
            assert abs(build.base_rates(rec, rates)[0] - want) < 1e-9, ccn


def test_maryland_has_no_ipps_dollars(hospitals):
    md = [h for h in hospitals if h["ccn"].startswith("21")]
    assert len(md) == 44
    assert all(h["rate"] is None and h["rate0"] is None and h["pay"] == ["md"] for h in md)
    assert sum(1 for h in md if h["cmi43"] and h["bills"]) == 43   # CMI figures stay


def test_every_hospital_has_a_name(hospitals):
    assert not [h["ccn"] for h in hospitals if not h["name"] or h["name"].startswith("Provider ")]


def test_rate_without_budget_neutrality(hospitals):
    """rate0 backs CMS's MS-DRG budget-neutrality factors out of the rate, between the operating and capital factors."""
    lo, hi = 1 / build.BN_CAPITAL, 1 / build.BN_OPERATING
    lo, hi = min(lo, hi), max(lo, hi)
    for h in hospitals:
        if h["rate"]:
            assert lo - 2e-6 < h["rate0"] / h["rate"] < hi + 2e-6, h["ccn"]


def test_budget_neutral_dollars_net_near_zero(hospitals):
    """With transfer-adjusted cases and the budget-neutrality factors, the national net is small next to the moves:
    CMS sized the factors to hold payment level (the remainder is mostly the cap policy)."""
    amounts = [round(h["ta44"], 4) * h["cas44"] * h["rate"] - round(h["ta43"], 4) * h["cas43"] * h["rate0"]
               for h in hospitals if h["rate"] and h["cas43"] and h["cas44"] and h["ta43"] and h["ta44"]]
    assert len(amounts) > 3000
    net, gross = math.fsum(amounts), math.fsum(abs(a) for a in amounts)
    assert abs(net) < 0.15 * gross


def test_sources_text_states_the_factors_the_build_uses():
    """index.html prints CMS's budget-neutrality factors; a later correction must change both or fail here."""
    text = (ROOT / "site" / "index.html").read_text()
    assert "0.998746 and 0.999730 operating" in text and "0.9984 capital" in text
    assert build.BN_OPERATING == 0.998746 * 0.999730 and build.BN_CAPITAL == 0.9984
