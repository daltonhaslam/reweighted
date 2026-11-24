"""Parsers for the CMS files. Values that are compared against CMS stay as strings."""
import csv
import glob
import pathlib
import re
import warnings

import openpyxl

warnings.filterwarnings("ignore", module="openpyxl")
ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"


def one(pattern):
    hits = sorted(glob.glob(str(RAW / pattern), recursive=True))
    if len(hits) != 1:
        raise FileNotFoundError("%s matched %d files" % (pattern, len(hits)))
    return hits[0]


def code(v):
    return str(v).strip().split(".")[0].zfill(3)


def is_drg(v):
    return v is not None and str(v).strip().split(".")[0].isdigit()


def ccn(v):
    """A CMS certification number. It becomes a file name and page text, so anything else stops the build."""
    s = str(v).strip().zfill(6)
    if not re.fullmatch(r"[0-9A-Z]{6}", s):
        raise ValueError("not a CCN: %r" % (v,))
    return s


def fix_text(v):
    """data.cms.gov names carry a few Windows-1252 bytes passed through as C1 controls (an en dash as U+0096)."""
    return "".join(ch.encode("latin-1").decode("cp1252", "replace") if "\x80" <= ch <= "\x9f" else ch for ch in v).strip()


# CMS title-cases provider names, which flattens initialisms ("Ucla", "Llc") and "Mc" names.
ACRONYMS = {w.lower(): w for w in (
    "UPMC HCA CHI ARH OSF UNC UF USC UMD UCLA UCI UCSF UC UCF MUSC UVA LSU UAB IU ECU AHN AHMC CAMC PIH UNM UW UH "
    "UT USMD UofL UPR IHS USD ACMH UP MD LLC LLP LP SSM RMC JFK SGMC HSHS PHS TRMC LDS CJW JPS DCH NMC LMH BMH "
    "CGH FHN NH MH TLC LPDS OCH MCG II III IV NYU OHSU UAMS VCU OU USA TN TX KS MN WI NE "
    # brand spellings CMS flattened
    "MercyOne OhioHealth HonorHealth TidalHealth UnityPoint AdventHealth ProMedica ThedaCare MultiCare PeaceHealth "
    "CentraCare BayCare UCHealth UMass HealthAlliance WakeMed MaineHealth").split()}
SMALL_WORDS = {"of", "and", "at", "the", "for", "in", "on", "with", "de", "del", "la", "las", "los"}


def tidy_name(name):
    """Repair the casing of a CMS provider name without touching anything else."""
    def fix(m):
        core, low = m.group(0), m.group(0).lower()
        if low[:2] in ("o'", "d'") and len(low) > 3 and core[2:].islower():
            return core[:2] + low[2].upper() + low[3:]
        if not core.istitle():
            return core                                    # already mixed case: leave alone
        if low in ACRONYMS:
            return ACRONYMS[low]
        if m.start() and low in SMALL_WORDS and low not in ("de", "del", "la", "las", "los"):
            return low                                     # "University of Maryland"; Spanish particles keep their capital
        if low.startswith("mc") and len(low) > 4:
            return "Mc" + low[2].upper() + low[3:]
        return core
    return re.sub(r"[A-Za-z][A-Za-z']*", fix, re.sub(r"\s{2,}", " ", fix_text(name)))


def raw_csv(sid):
    return str(RAW / (sid + ".csv"))


def _open(path, encoding="cp1252"):
    """CMS rule files are Windows-1252; the data.cms.gov CSVs are UTF-8."""
    return open(path, encoding=encoding, newline="")


def clean(v):
    return "" if v is None else str(v).strip()


T5_FIELDS = ("pac", "special", "mdc", "type", "title", "w_uncapped", "w", "gmlos", "amlos")


def table5_txt(path):
    """Table 5 from CMS's tab-delimited text. Returns {drg: {field: string}}."""
    out = {}
    with _open(path) as f:
        for row in csv.reader(f, delimiter="\t"):
            if len(row) >= 10 and is_drg(row[0]):
                # CMS prints "." for the two DRGs that carry no weight (998, 999).
                out[code(row[0])] = dict(zip(T5_FIELDS, ("" if clean(c) == "." else clean(c) for c in row[1:10])))
    return out


def table5_xlsx(path, sheet=None):
    """The same table from CMS's workbook: an independent read used by the tests."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet] if sheet else wb.worksheets[0]
    out = {}
    for row in ws.iter_rows(values_only=True):
        if row and len(row) >= 10 and is_drg(row[0]):
            out[code(row[0])] = dict(zip(T5_FIELDS, row[1:10]))
    return out


def impact(path, sheet_hint, required=()):
    """Impact file rows as dicts keyed by CMS's own column headers.

    `required` lists the headers the build depends on; a renamed column fails here
    instead of producing empty figures downstream.
    """
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    names = [n for n in wb.sheetnames if sheet_hint.lower() in n.lower()]
    if len(names) != 1:
        raise ValueError("sheet hint %r matched %r" % (sheet_hint, names))
    rows = wb[names[0]].iter_rows(values_only=True)
    header = None
    out = {}
    for row in rows:
        if header is None:
            if row and clean(row[0]).lower().startswith("provider number"):
                header = [clean(c) for c in row]
                missing = [c for c in required if c not in header]
                if missing:
                    raise KeyError("%s: missing columns %r" % (path, missing))
            continue
        if row and row[0] and clean(row[0]).isdigit():
            rec = dict(zip(header, row))
            out[ccn(rec[header[0]])] = rec
    if not out:
        raise ValueError("%s: no hospital rows found under a 'Provider Number' header" % path)
    return out


def cmi_file(path):
    """Billed case mix index file: {ccn: (cmi string, cases)}."""
    out = {}
    with _open(path) as f:
        for row in csv.reader(f, delimiter="\t"):
            if len(row) >= 3 and row[0].strip().isdigit():
                out[ccn(row[0])] = (row[1].strip(), int(row[2].replace(",", "")))
    return out


def aor(path, *sheet_hints):
    """National cases by DRG from AOR sheets of one workbook: a {drg: cases} dict per hint."""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    tables = []
    for hint in sheet_hints:
        names = [n for n in wb.sheetnames
                 if hint.lower() in n.lower().replace(" ", "") and "2drg" not in n.lower() and "desc" not in n.lower()]
        if len(names) != 1:
            raise ValueError("sheet hint %r matched %r of %r" % (hint, names, wb.sheetnames))
        tables.append({code(row[0]): int(float(row[1]))
                       for row in wb[names[0]].iter_rows(values_only=True) if row and is_drg(row[0])})
    return tables


def table1(path):
    """National standardized amounts (full update, quality + EHR column) and the capital rate, from Tables 1A-1E."""
    money = lambda cell: float(cell.replace("$", "").replace(",", "").strip())  # noqa: E731
    rates, table = {}, None
    with _open(path) as f:
        for row in csv.reader(f, delimiter="\t"):
            head = row[0].strip().upper() if row else ""
            if head.startswith("TABLE 1"):
                table = head[6:8]
            elif table in ("1A", "1B") and head.startswith("$"):
                key = "hi" if table == "1A" else "lo"  # 1A: wage index above 1; 1B: at or below 1
                rates["labor_" + key], rates["nonlabor_" + key] = money(row[0]), money(row[1])
                table = None
            elif table == "1D" and head == "NATIONAL":
                rates["capital"] = money(row[1])
                table = None
    if len(rates) != 5:
        raise ValueError("Table 1 parse found %r" % rates)
    return rates


def provider_service(path):
    """Public DRG mix: {ccn: {drg: discharges}} plus {ccn: (name, city, state)}."""
    mix, who = {}, {}
    with _open(path, "utf-8-sig") as f:
        for r in csv.DictReader(f):
            key = ccn(r["Rndrng_Prvdr_CCN"])
            mix.setdefault(key, {})[code(r["DRG_Cd"])] = int(r["Tot_Dschrgs"])
            who[key] = (tidy_name(r["Rndrng_Prvdr_Org_Name"]), fix_text(r["Rndrng_Prvdr_City"]), r["Rndrng_Prvdr_State_Abrvtn"].strip())
    return mix, who


def provider_totals(path):
    """Unsuppressed totals by hospital: {ccn: dict}."""
    out = {}
    with _open(path, "utf-8-sig") as f:
        for r in csv.DictReader(f):
            out[ccn(r["Rndrng_Prvdr_CCN"])] = {
                "name": tidy_name(r["Rndrng_Prvdr_Org_Name"]), "city": fix_text(r["Rndrng_Prvdr_City"]),
                "state": r["Rndrng_Prvdr_State_Abrvtn"].strip(), "discharges": int(r["Tot_Dschrgs"]),
                "days": int(r["Tot_Days"]) if r["Tot_Days"] else None,
            }
    return out
