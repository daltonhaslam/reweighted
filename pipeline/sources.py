"""Every file the site is built from. Primary government sources only.

`python3 pipeline/fetch.py` downloads anything missing into data/raw/ (gitignored)
and rewrites data/SOURCES.md with the URL, retrieval date and SHA-256 of each file.
"""
CMS = "https://www.cms.gov/files/zip/"
DATA = "https://data.cms.gov/sites/default/files/"

SOURCES = [
    # id, url, what it is
    ("t5_fy2027", CMS + "fy2027-ipps-fr-table-5.zip",
     "FY 2027 IPPS final rule and correction notice, Table 5 (CMS-1849-F / CMS-1849-CN): MS-DRG v44 weights, GMLOS, AMLOS"),
    ("t5_fy2026", CMS + "fy2026-ipps-fr-table-5.zip",
     "FY 2026 IPPS final rule, Table 5 (CMS-1833-F): MS-DRG v43 weights, GMLOS, AMLOS"),
    ("t5_fy2025", CMS + "fy-2025-ipps-final-rule-table-5.zip",
     "FY 2025 IPPS final rule and correction notice, Table 5: MS-DRG v42 weights (a link in the chain for the old spinal-fusion DRGs)"),
    ("t5_fy2024", CMS + "fy2024-ipps-fr-table-5.zip",
     "FY 2024 IPPS final rule, Table 5: MS-DRG v41 weights (only for the spinal-fusion DRGs deleted in v42 that still appear in 2024 claims)"),
    ("impact_fy2027", CMS + "fy2027-ipps-fr-impact-file.zip",
     "FY 2027 IPPS final rule and correction notice impact file: each hospital's case-mix index on FY 2025 claims under grouper v43 and v44"),
    ("impact_fy2026", CMS + "fy2026-ipps-fr-impact-file.zip",
     "FY 2026 IPPS final rule impact file: each hospital's case-mix index on FY 2024 claims under grouper v43"),
    ("cmi_fy2027", CMS + "fy2027-ipps-fr-case-mix-index.zip",
     "FY 2027 case mix index file: billed CMI by hospital, FY 2025 claims"),
    ("cmi_fy2026", CMS + "fy2026-ipps-fr-case-mix-index.zip",
     "FY 2026 case mix index file: billed CMI by hospital, FY 2024 claims"),
    ("aor_fy2027", CMS + "fy2027-ipps-fr-aor-bor.zip",
     "FY 2027 AOR/BOR file: national case counts by MS-DRG, the same FY 2025 claims grouped under v43 and v44"),
    ("aor_fy2026", CMS + "fy2026-ipps-fr-aor-bor.zip",
     "FY 2026 AOR/BOR file: national case counts by MS-DRG, FY 2024 claims grouped under v42 and v43"),
    ("aor_fy2025", CMS + "fy-2025-ipps-final-aor/bor-file.zip",
     "FY 2025 AOR/BOR file: national case counts by MS-DRG, FY 2023 claims grouped under v41 and v42"),
    ("t1_fy2027", CMS + "fy2027-ipps-fr-table-1a-1e.zip",
     "FY 2027 Tables 1A-1E: national standardized amounts and capital federal rate"),
    ("prvsvc_2024", DATA + "2026-04/828defb5-c9e6-4442-8c1b-f27bc0799daf/MUP_INP_RY26_P03_V10_DY24_PrvSvc.CSV",
     "Medicare Inpatient Hospitals - by Provider and Service, calendar year 2024: discharges by hospital and MS-DRG (cells under 11 suppressed)"),
    ("prv_2024", DATA + "2026-04/d9525c59-002b-45b3-af22-c81061a62dcd/mup_inp_ry26_p04_v10_dy24_prv.csv",
     "Medicare Inpatient Hospitals - by Provider, calendar year 2024: each hospital's total discharges, unsuppressed"),
]
