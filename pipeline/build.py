#!/usr/bin/env python3
"""Build the site's data files from the CMS sources.

    python3 pipeline/build.py

Writes site/data/drgs.json, hospitals.json, national.json and mix/<NN>.json.
All sums use math.fsum so results are identical across Python versions.
"""
import json
import math
import pathlib
import re
import statistics
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import cms  # noqa: E402
from static_pages import write_all as write_static_pages  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data"

TILT_MIN_CASES = 100  # hospitals with fewer Medicare cases are left out of the fitted line

# MS-DRG families CMS restructured for FY 2027 (grouper v43 -> v44). A case in a deleted
# DRG has no FY 2027 weight of its own, so it gets its FY 2026 weight scaled by how the
# whole family's average weight moved on CMS's own FY 2025 claims (AOR file, both groupers).
POOLS_V44 = {
    "pacemaker": ["258", "259", "260", "261", "262", "210", "211"],
    "other-circulatory": ["264", "361", "362"],
    "gyn-malignancy": ["734", "735", "736", "737", "738", "739", "740", "741", "731", "732", "733"],
    "spinal-fusion": ["402", "426", "427", "428", "429", "430", "447", "448", "450", "451",
                      "456", "457", "458", "523", "524", "525"],
    "joint-revision-infection": ["463", "464", "465", "466", "467", "468", "485", "486", "487", "488", "489",
                                 "400", "403", "404", "449"],
}
# Spinal-fusion DRGs deleted in v42 (FY 2025) that still appear in January-September 2024 claims.
# Their FY 2026 weight is their last (FY 2024) weight carried forward through two same-claims steps:
# v41 -> v42 on FY 2023 claims, then FY 2025 -> FY 2026 weights on FY 2024 claims.
SPINE_V41 = ["453", "454", "455", "456", "457", "458", "459", "460"]
SPINE_V43 = [c for c in POOLS_V44["spinal-fusion"] if c < "523"]  # the family before FY 2027 added 523-525
# Hypertensive encephalopathy DRGs deleted in v43; CMS moved them, tier for tier, into 070-072.
SUCCESSOR = {"077": "070", "078": "071", "079": "072"}
# Impact-file columns the build reads; a rename in a future file fails loudly in cms.impact().
IMPACT_COLUMNS = ["Name", "Bills", "CMIV43", "CMIV44", "TACMIV43", "TACMIV44", "CASETA43", "CASETA44",
                  "FY 2027 Wage Index", "GAF", "Cost of Living Adjustment", "Beds", "Provider Type", "URGEO", "Region",
                  "MDH Flag", "Proxy Quality Reduction", "Proxy EHR Reduction"]

# The MS-DRG reclassification and recalibration budget-neutrality factors CMS built into the FY 2027 rates. Weight
# renormalization alone does not hold payment level (FY 2027 final rule, Addendum II.A.4.a), so the FY 2026 side of
# every dollar figure is priced at the rate without them. Operating: 0.998746 before the cap x 0.999730 for the
# 10-percent cap (correction notice 2026-19946, item 17). Capital: 0.9984 (0.9987 x 0.9997, 91 FR 50393-94; the
# correction notice, item 23, keeps it).
BN_OPERATING = 0.998746 * 0.999730
BN_CAPITAL = 0.9984
MARYLAND = "21"              # CCN state code. Maryland hospitals are not paid under the IPPS (AHEAD model).
SCH_TYPES = {"16", "17", "21", "22"}   # impact-file provider types paid as sole community hospitals
# Three impact-file rows carry no name and no public-file row: CMS Hospital Enrollments (data.cms.gov, 2026-12 release).
NAME_FILL = {
    "090012": {"name": "Cedar Hill Regional Medical Center", "city": "Washington", "state": "DC"},
    "420117": {"name": "MUSC Health Black River Medical Center", "city": "Cades", "state": "SC"},
    "670330": {"name": "Amarillo North Texas Emergency Center", "city": "Amarillo", "state": "TX"},
}


# Severity tiers, read from the end of an MS-DRG title. M: with MCC, C: with CC, N: without CC/MCC,
# X: with CC/MCC, W: without MCC. "WITH MCC OR ..." riders stay in the MCC tier.
TIER = re.compile(r"\s+(WITH MCC|WITH CC/MCC|WITH CC|WITHOUT CC/MCC|WITHOUT MCC)(\s+OR\s+.+)?$")
TIER_CODE = {"WITH MCC": "M", "WITH CC": "C", "WITHOUT CC/MCC": "N", "WITH CC/MCC": "X", "WITHOUT MCC": "W"}


def severity_families(table):
    """Group a Table 5 into base-DRG families: {drg: (family id, tier)} for DRGs that have siblings."""
    groups = {}
    for c, row in table.items():
        m = TIER.search(row["title"])
        if m and row["w"]:
            groups.setdefault((row["mdc"], row["type"], row["title"][:m.start()]), []).append((c, TIER_CODE[m.group(1)]))
    out = {}
    for members in groups.values():
        tiers = [t for _, t in members]
        if len(members) > 1 and len(set(tiers)) == len(tiers):
            fam = min(c for c, _ in members)
            for c, t in members:
                out[c] = (fam, t)
    return out


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def avg(codes, cases, table, field):
    """Case-weighted mean of a Table 5 field over a set of DRGs."""
    pairs = [(cases[c], float(table[c][field])) for c in codes if cases.get(c) and c in table and table[c][field]]
    total = math.fsum(n for n, _ in pairs)
    return math.fsum(n * v for n, v in pairs) / total


def load():
    s = {}
    s["t24"] = cms.table5_txt(cms.one("t5_fy2024/*.txt"))
    s["t25"] = cms.table5_txt(cms.one("t5_fy2025/*Correction Notice Table 5.txt"))
    s["t26"] = cms.table5_txt(cms.one("t5_fy2026/*.txt"))
    s["t27"] = cms.table5_txt(cms.one("t5_fy2027/*CN Table 5.txt"))
    s["t27_fr"] = cms.table5_txt(cms.one("t5_fy2027/*FR Table 5.txt"))
    s["imp27"] = cms.impact(cms.one("impact_fy2027/*.xlsx"), "CN", IMPACT_COLUMNS)
    s["imp26"] = cms.impact(cms.one("impact_fy2026/*.xlsx"), "FY 2026 FR", ["CMIV42", "CMIV43", "Bills"])
    s["rates"] = cms.table1(cms.one("t1_fy2027/*CN Tables 1A - 1E.txt"))
    s["billed25"] = cms.cmi_file(cms.one("cmi_fy2027/*(CN 2027).txt"))
    s["billed24"] = cms.cmi_file(cms.one("cmi_fy2026/*.txt"))
    s["n43"], s["n44"] = cms.aor(cms.one("aor_fy2027/**/FY2027 CN AOR_BOR.xlsx"), "AORv43", "AORv44")
    s["n42_fy24"], s["n43_fy24"] = cms.aor(cms.one("aor_fy2026/*.xlsx"), "AORv42", "AORv43")
    s["n41_fy23"], s["n42_fy23"] = cms.aor(cms.one("aor_fy2025/*CN*/*.xlsx"), "AORv41", "AORv42")
    s["mix"], s["who"] = cms.provider_service(cms.raw_csv("prvsvc_2024"))
    s["tot"] = cms.provider_totals(cms.raw_csv("prv_2024"))
    return s


def ratio(new, n_new, t_new, old, n_old, t_old):
    """How a DRG family's average weight and GMLOS moved between two groupings of claims."""
    return {k: avg(new, n_new, t_new, f) / avg(old, n_old, t_old, f) for k, f in (("w", "w"), ("g", "gmlos"))}


def drg_table(s):
    """One row per DRG code a reader can meet: both tables, plus estimates for dead codes."""
    t24, t26, t27 = s["t24"], s["t26"], s["t27"]
    pool_of, ratios = {}, {}
    for name, codes in POOLS_V44.items():
        old = [c for c in codes if c in t26]
        new = [c for c in codes if c in t27]
        ratios[name] = dict(ratio(new, s["n44"], t27, old, s["n43"], t26),
                            cases43=sum(s["n43"].get(c, 0) for c in old), cases44=sum(s["n44"].get(c, 0) for c in new))
        for c in codes:
            pool_of[c] = name
    # A deleted DRG outside every family would silently lose its FY 2027 estimate; a new one would skew a ratio.
    orphans = [c for c in set(t26) ^ set(t27) if c not in pool_of]
    if orphans:
        raise ValueError("restructured DRGs not assigned to a family: %r" % sorted(orphans))
    step1 = ratio(SPINE_V43, s["n42_fy23"], s["t25"], SPINE_V41, s["n41_fy23"], t24)   # regrouping, FY 2023 claims
    step2 = ratio(SPINE_V43, s["n43_fy24"], t26, SPINE_V43, s["n42_fy24"], s["t25"])  # reweighting, FY 2024 claims
    spine = {k: step1[k] * step2[k] for k in step1}
    ratios["spinal-fusion-v41"] = spine

    fam26, fam27 = severity_families(t26), severity_families(t27)
    seen = set()
    for m in s["mix"].values():
        seen.update(m)
    rows = {}
    for c in sorted(set(t26) | set(t27) | seen):
        a, b = t26.get(c), t27.get(c)
        src = b or a or t24.get(c)
        if src is None or not (src["w"] or (a and a["w"]) or c in t24):
            continue
        row = {"t": src["title"], "m": src["mdc"], "y": src["type"][:1],
               "pac": int(src["pac"] == "Yes") + int(src["special"] == "Yes")}
        if a and a["w"]:
            row["w26"], row["g26"] = a["w"], a["gmlos"]
        if b and b["w"]:
            row["w27"], row["g27"] = b["w"], b["gmlos"]
            if b["w_uncapped"] != b["w"]:
                row["u27"] = b["w_uncapped"]
        if a and a["w"] and a["w_uncapped"] != a["w"]:
            row["u26"] = a["w_uncapped"]
        if c in s["n43"]:
            row["n43"] = s["n43"][c]
        if c in s["n44"]:
            row["n44"] = s["n44"][c]
        if c in pool_of:
            row["pool"] = pool_of[c]
        if fam26.get(c) and fam26.get(c) == fam27.get(c):   # same family and tier under both tables
            row["fam"], row["tier"] = fam27[c]
        # Estimates for codes missing from one table or both.
        if "w26" not in row and c in SUCCESSOR:
            d = SUCCESSOR[c]
            row.update(w26=t26[d]["w"], g26=t26[d]["gmlos"], w27=t27[d]["w"], g27=t27[d]["gmlos"], est="succ", via=d)
        elif "w26" not in row and c in SPINE_V41 and c in t24:
            w = float(t24[c]["w"]) * spine["w"]
            g = float(t24[c]["gmlos"]) * spine["g"]
            r = ratios["spinal-fusion"]
            row.update(w26="%.4f" % w, g26="%.1f" % g, w27="%.4f" % (w * r["w"]), g27="%.1f" % (g * r["g"]),
                       est="v41", pool="spinal-fusion")
        elif "w26" in row and "w27" not in row and c in pool_of:
            r = ratios[pool_of[c]]
            row.update(w27="%.4f" % (float(row["w26"]) * r["w"]), g27="%.1f" % (float(row["g26"]) * r["g"]), est="pool27")
        elif "w27" in row and "w26" not in row and c in pool_of:
            # New for FY 2027: what the same case would have weighed before, so pasted current-year volumes price.
            r = ratios[pool_of[c]]
            row.update(w26="%.4f" % (float(row["w27"]) / r["w"]), g26="%.1f" % (float(row["g27"]) / r["g"]), est="pool26")
        if "w26" in row or "w27" in row:
            rows[c] = row
    return rows, ratios


def mix_summary(mix, drgs):
    """CMI and expected GMLOS of a DRG mix under each table. Mirrors site/js/calc.js."""
    use = [(n, drgs[c]) for c, n in mix.items() if c in drgs and "w26" in drgs[c] and "w27" in drgs[c]]
    cases = sum(n for n, _ in use)
    if not cases:
        return None

    def f(k):
        return math.fsum(n * float(d[k]) for n, d in use) / cases

    w26 = math.fsum(n * float(d["w26"]) for n, d in use)
    est = math.fsum(n * float(d["w26"]) for n, d in use if "est" in d)
    return {"cases": cases, "cmi26": f("w26"), "cmi27": f("w27"), "g26": f("g26"), "g27": f("g27"),
            "est_share": est / w26, "dropped": sum(mix.values()) - cases}


def base_rates(rec, rates):
    """Wage-adjusted federal rate per unit of weight, operating + capital, before add-ons: (FY 2027 rate, the same
    rate without the MS-DRG budget-neutrality factors). (None, None) where the file has no index.
    The operating COLA (Alaska, Hawaii) scales the nonlabor share; the GAF already includes the capital COLA."""
    wi, gaf, cola = num(rec.get("FY 2027 Wage Index")), num(rec.get("GAF")), num(rec.get("Cost of Living Adjustment")) or 1.0
    if not wi or not gaf:
        return None, None
    tier = "hi" if wi > 1 else "lo"
    op = rates["labor_" + tier] * wi + rates["nonlabor_" + tier] * cola
    cap = rates["capital"] * gaf
    return op + cap, op / BN_OPERATING + cap / BN_CAPITAL


def pay_notes(ccn, rec):
    """How CMS's payment may differ from the federal-rate dollar figure: md (not paid under the IPPS, so no dollar
    figure), sch / mdh (paid partly or wholly on a hospital-specific rate), reduced (quality-reporting or EHR
    reduction to the update). None if none. The one place these rules live; the site reads the codes."""
    if ccn.startswith(MARYLAND):
        return ["md"]
    out = [k for k, hit in (("sch", cms.clean(rec.get("Provider Type")) in SCH_TYPES),
                            ("mdh", cms.clean(rec.get("MDH Flag")) == "Y"),
                            ("reduced", 1 in (num(rec.get("Proxy Quality Reduction")), num(rec.get("Proxy EHR Reduction"))))) if hit]
    return out or None


def r(x, n=4):
    return None if x is None else round(x, n)


def tilt_stats(pairs):
    """The shape of one reset across hospitals. `pairs` is [(CMI before, CMI after, cases)].
    Fits percent change on log CMI for hospitals with enough cases to be steady."""
    pts = [(math.log(a), 100 * (b / a - 1)) for a, b, n in pairs if n >= TILT_MIN_CASES]
    mx, my = math.fsum(x for x, _ in pts) / len(pts), math.fsum(y for _, y in pts) / len(pts)
    slope = math.fsum((x - mx) * (y - my) for x, y in pts) / math.fsum((x - mx) ** 2 for x, _ in pts)
    intercept = my - slope * mx
    changes = sorted(b / a - 1 for a, b, _ in pairs)
    return {"slope": r(slope, 4), "intercept": r(intercept, 4), "pivot": r(math.exp(-intercept / slope), 3),
            "per_doubling": r(slope * math.log(2), 2), "fitted": len(pts), "min_cases": TILT_MIN_CASES,
            "of": len(changes), "fell": sum(1 for c in changes if c < 0), "median": r(statistics.median(changes), 6)}


def cmi_pairs(imp, before, after):
    """(CMI before, CMI after, Bills) for every hospital in an impact file that has both CMIs."""
    out = {}
    for ccn, rec in imp.items():
        a, b = num(rec.get(before)), num(rec.get(after))
        if a and b:
            out[ccn] = (a, b, num(rec.get("Bills")) or 0)
    return out


def main():
    s = load()
    drgs, ratios = drg_table(s)
    imp27, imp26 = s["imp27"], s["imp26"]

    # The impact file has no state column. For the few hospitals absent from the public file, take the
    # state from the CCN prefix, but only where every public-file hospital with that prefix agrees.
    seen_states = {}
    for ccn, t in s["tot"].items():
        seen_states.setdefault(ccn[:2], set()).add(t["state"])
    prefix_state = {k: v.pop() for k, v in seen_states.items() if len(v) == 1}

    cols = ["ccn", "name", "city", "st", "bills", "cmi43", "cmi44", "ta43", "ta44", "billed24", "billed25",
            "tot24", "vis24", "p26", "p27", "pg26", "pg27", "anchor", "est", "rate", "beds", "ptype", "urban",
            "cas43", "cas44", "rate0", "pay"]
    hospitals = []
    for ccn in sorted(set(imp27) | set(s["mix"])):
        i27, i26 = imp27.get(ccn, {}), imp26.get(ccn, {})
        who = s["tot"].get(ccn) or {}
        name = who.get("name") or (s["who"].get(ccn) or ("",))[0] or cms.tidy_name(cms.clean(i27.get("Name")))
        fill = NAME_FILL.get(ccn, {})
        name = name or fill.get("name")
        if not name:
            raise ValueError("no name for %s: add it to NAME_FILL" % ccn)
        pay = pay_notes(ccn, i27)
        m = mix_summary(s["mix"].get(ccn, {}), drgs)
        bills = num(i27.get("Bills"))
        rate, rate0 = base_rates(i27, s["rates"]) if i27 and "md" not in (pay or []) else (None, None)
        hospitals.append([
            ccn, name, who.get("city") or fill.get("city", ""), who.get("state") or fill.get("state") or prefix_state.get(ccn[:2], "PR" if num(i27.get("Region")) == 40 else ""),
            int(bills) if bills else None,
            num(i27.get("CMIV43")), num(i27.get("CMIV44")), num(i27.get("TACMIV43")), num(i27.get("TACMIV44")),
            num(s["billed24"].get(ccn, (None,))[0]), num(s["billed25"].get(ccn, (None,))[0]),
            who.get("discharges"), m and m["cases"], r(m and m["cmi26"], 5), r(m and m["cmi27"], 5),
            r(m and m["g26"], 4), r(m and m["g27"], 4), num(i26.get("CMIV43")), r(m and m["est_share"], 4),
            r(rate, 2), num(i27.get("Beds")), cms.clean(i27.get("Provider Type")) or None,
            (cms.clean(i27.get("URGEO")) or None),
            num(i27.get("CASETA43")), num(i27.get("CASETA44")), r(rate0, 2), pay,
        ])

    # National picture on CMS's own FY 2025 claims, grouped both ways.
    t26, t27 = s["t26"], s["t27"]
    c43 = [c for c in s["n43"] if c in t26 and t26[c]["w"]]
    c44 = [c for c in s["n44"] if c in t27 and t27[c]["w"]]
    both = [c for c in t26 if c in t27 and t26[c]["w"] and t27[c]["w"]]

    def moved(field, sign):
        """How many DRGs present in both tables went up (1), down (-1) or stayed (0) on a field."""
        diffs = (float(t27[c][field]) - float(t26[c][field]) for c in both)
        return sum(1 for d in diffs if (d > 0) - (d < 0) == sign)

    national = {
        "cases": sum(s["n43"][c] for c in c43),
        "cmi26": r(avg(c43, s["n43"], t26, "w"), 5), "cmi27": r(avg(c44, s["n44"], t27, "w"), 5),
        "g26": r(avg(c43, s["n43"], t26, "gmlos"), 4), "g27": r(avg(c44, s["n44"], t27, "gmlos"), 4),
        "drgs26": sum(1 for c in t26 if t26[c]["w"]), "drgs27": sum(1 for c in t27 if t27[c]["w"]),
        "w_up": moved("w", 1), "w_down": moved("w", -1),
        "g_up": moved("gmlos", 1), "g_down": moved("gmlos", -1), "g_same": moved("gmlos", 0),
        "capped27": sum(1 for c in t27 if t27[c]["w"] and t27[c]["w"] != t27[c]["w_uncapped"]),
        "new27": sorted(c for c in t27 if c not in t26), "deleted27": sorted(c for c in t26 if c not in t27),
        "pools": {k: {kk: r(vv, 5) if isinstance(vv, float) else vv for kk, vv in v.items()} for k, v in ratios.items()},
        "rates": s["rates"],
        "tilt": tilt_stats(list(cmi_pairs(imp27, "CMIV43", "CMIV44").values())),
        "tilt_last_year": tilt_stats(list(cmi_pairs(imp26, "CMIV42", "CMIV43").values())),
        "fr_vs_cn_changed": sum(1 for c in t27 if (t27[c]["w"], t27[c]["gmlos"]) != (s["t27_fr"][c]["w"], s["t27_fr"][c]["gmlos"])),
    }

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "mix").mkdir(exist_ok=True)

    def dump(path, obj):
        path.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False) + "\n")

    dump(OUT / "drgs.json", drgs)
    dump(OUT / "hospitals.json", {"cols": cols, "rows": hospitals})
    dump(OUT / "national.json", national)
    dump(OUT / "lastyear.json", {c: [r(a, 4), r(b, 4), int(n)] for c, (a, b, n) in sorted(cmi_pairs(imp26, "CMIV42", "CMIV43").items())})
    shards = {}
    for ccn, m in s["mix"].items():
        flat = []
        for c, n in sorted(m.items(), key=lambda kv: (-kv[1], kv[0])):
            flat += [int(c), n]
        shards.setdefault(ccn[:2], {})[ccn] = flat
    for row in hospitals:   # an empty file for a prefix with no public mix: the browser reads a 404 as a failed download
        shards.setdefault(row[0][:2], {})
    for old in (OUT / "mix").glob("*.json"):
        old.unlink()
    for prefix, block in shards.items():
        dump(OUT / "mix" / (prefix + ".json"), block)
    write_static_pages([dict(zip(cols, row)) for row in hospitals])
    print("drgs %d, hospitals %d (with mix %d), shards %d" % (len(drgs), len(hospitals), len(s["mix"]), len(shards)))
    return s, drgs, hospitals, national


if __name__ == "__main__":
    main()
