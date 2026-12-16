import { FY_FROM, FY_TO } from "./config.js";

// Small shared helpers: DOM shortcuts, number formats, DRG titles and body-system names.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const MINUS = "−";
// node (the tests) imports this file too, and has no matchMedia
export const reduceMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

/**
 * One tab stop for a list of rows: Tab lands on the row last visited, the arrow keys move between
 * rows, Home and End jump to the ends. Returns a reset to call after the rows are re-rendered.
 */
export function roving(list, sel) {
  const items = () => [...list.querySelectorAll(sel)];
  const hold = (it) => items().forEach((x) => { x.tabIndex = x === it ? 0 : -1; });
  list.addEventListener("focusin", (e) => { const it = e.target.closest(sel); if (it) hold(it); });
  list.addEventListener("keydown", (e) => {
    const it = e.target.closest(sel); if (!it) return;
    const all = items(), i = all.indexOf(it);
    const j = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
    if (j === undefined || !all[j]) return;
    e.preventDefault();
    all[j].focus();
  });
  const reset = () => hold(items()[0]);
  reset();
  return reset;
}

/** Quantile of an ascending array, linear between ranks (p = 0.5 is the median). */
export function quantile(sorted, p) {
  const k = (sorted.length - 1) * p, a = Math.floor(k), b = Math.ceil(k);
  return sorted[a] + (sorted[b] - sorted[a]) * (k - a);
}

/** "Hugo, OK": a hospital's city and state, either of which can be missing. Plain text: escape it before inserting. */
export const place = (h) => [h.city, h.st].filter(Boolean).join(", ");
/** "Hugo, OK, 34 beds": place plus the bed count when there is one. Plain text: escape it before inserting. */
export const placeLine = (h) => [place(h), h.beds ? `${int(h.beds)} beds` : ""].filter(Boolean).join(", ");

/** A change's direction as a class name: "up", "dn" or "flat". Color comes from the CSS, never inline. */
export const dir = (x) => (x > 0 ? "up" : x < 0 ? "dn" : "flat");

export const int = (n) => Math.round(n).toLocaleString("en-US");
/** Whole dollars for a positive amount: 2343.4 -> "$2,343" (rw.js's RW.fmt.usd). For "about $11,000", use usd. */
export const usd0 = (x) => "$" + int(x);
export const fix = (n, d) => Number(n).toFixed(d);
const sign = (n) => (n > 0 ? "+" : n < 0 ? MINUS : "");
/** Signed percent from a ratio: -0.0054 -> "−0.54%". A value that rounds to zero carries no sign. */
export const pct = (x, d = 2) => {
  const v = Math.abs(x * 100).toFixed(d);
  return (Number(v) === 0 ? "" : sign(x)) + v + "%";
};
/** Signed number, e.g. CMI points. */
export const pts = (x, d = 4) => {
  const v = Math.abs(x).toFixed(d);
  return (Number(v) === 0 ? "" : sign(x)) + v;
};
/** Unsigned percent from a ratio: 0.5 -> "50.0%" (d = 1). */
export const pctU = (x, d = 2) => fix(x * 100, d) + "%";
/** Percentage points between two ratios, unsigned: 0.0012 -> "0.12". */
export const pp = (x, d = 2) => Math.abs(x * 100).toFixed(d);
/** "−0.0073 index points" and "0.12 percentage points": the number and its unit, as every sentence prints them. */
export const idxPts = (x) => pts(x) + " index points";
export const pctPts = (x) => pp(x) + " percentage points";
/** To the cent. */
export const cents = (x) => Math.round(x * 100) / 100;
/** A payment rate as it prints, to the cent; null when the hospital has none. */
export const printedRate = (r) => (r ? cents(r) : null);
/** Round to 4 decimals, the precision CMS prints a case-mix index at. */
export const round4 = (x) => Math.round(x * 1e4) / 1e4;
/**
 * The change between two values as they print at d decimals: the difference of the rounded values,
 * so "1.7090 to 1.7101" always reads +0.0011 beside it. Whole units of the last digit, so no float noise.
 */
export const delta = (a, b, d = 4) => (Math.round(b * 10 ** d) - Math.round(a * 10 ** d)) / 10 ** d;
/** Decimals for a GMLOS pair: two, or three when two would print the same number for two different values. */
export const losDp = (a, b) => (fix(a, 2) === fix(b, 2) && fix(a, 3) !== fix(b, 3) ? 3 : 2);
/** 1 -> "1st", 63 -> "63rd", 112 -> "112th". */
export const ordinal = (n) => {
  const t = n % 100, s = t >= 11 && t <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th";
  return int(n) + s;
};
/**
 * The percent change between two values as they print at d decimals, so the percent beside "2.78 to 2.72"
 * is the −2.2% a reader gets from those two numbers, not the −2.0% of the unrounded ones.
 */
export const ratio = (a, b, d = 4) => Math.round(b * 10 ** d) / Math.round(a * 10 ** d) - 1;
/**
 * Dollars rounded to two significant figures, unsigned: $546 -> 550, $306,428 -> 310,000. Below $10,000 the
 * step is $100 or finer, and it is never below $1.
 */
export const roundUsd = (x) => {
  const a = Math.abs(x);
  if (a < 1) return 0;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(a)) - 1);
  return Math.round(a / step) * step;
};
/** "$550", "$310,000", "$1.3 million": a dollar figure at two significant figures, unsigned. */
export const usd = (x) => {
  const v = roundUsd(x);
  return v >= 1e9 ? `$${v / 1e9} billion` : v >= 1e6 ? `$${v / 1e6} million` : "$" + v.toLocaleString("en-US");
};
/** Two-decimal number with thousands separators. */
export const num2 = (x) => x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (x) => "$" + num2(Math.abs(x));
/** Share of a whole as a whole-number percent, never claiming 0% or 100% when it is not. */
export const share = (x) => {
  if (x > 0 && x < 0.005) return "under 1%";
  if (x < 1 && x > 0.995) return "over 99%";
  return Math.round(x * 100) + "%";
};
/** A national group ({n, fell}, report.national) as its tables print it: "2,354 of 3,075 (77%)". */
export const fellOf = (g) => `${int(g.fell)} of ${int(g.n)} (${share(g.fell / g.n)})`;
/** A case mix index as CMS prints it, to 4 decimals. */
export const cmi = (v) => fix(v, 4);

/* CMS prints titles in capitals. Sentence-case them and keep the abbreviations coders expect. */
const KEEP = new Set(["MCC", "CC", "MV", "ECMO", "CAR", "AICD", "AMI", "AMA", "CNS", "HIV", "PTCA", "TPA", "URI",
  "O.R.", "C.D.E.", "D&C", "II", "III", "IV", "GI", "ENT", "TIA", "COPD", "PDX", "ICD", "CABG", "PCI", "CC/MCC",
  "MCC/CC"]);
export function drgTitle(raw) {
  let s = raw.replace(/[A-Z](?:[A-Z.&/]*[A-Z.])?/g, (w) => {
    if (KEEP.has(w)) return w;
    if (w.endsWith(".") && KEEP.has(w.slice(0, -1))) return w;
    return w.toLowerCase();
  });
  s = s.replace(/\bt-cell\b/g, "T-cell").replace(/\bhiv\b/g, "HIV");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** MDC code -> [short name, full name]. */
export const MDC = {
  PRE: ["Pre-MDC", "Transplants, ECMO and tracheostomy (pre-MDC)"],
  "01": ["Nervous", "Nervous system"],
  "02": ["Eye", "Eye"],
  "03": ["Ear, nose, throat", "Ear, nose, mouth and throat"],
  "04": ["Respiratory", "Respiratory system"],
  "05": ["Circulatory", "Circulatory system"],
  "06": ["Digestive", "Digestive system"],
  "07": ["Liver, pancreas", "Hepatobiliary system and pancreas"],
  "08": ["Musculoskeletal", "Musculoskeletal system and connective tissue"],
  "09": ["Skin, breast", "Skin, subcutaneous tissue and breast"],
  "10": ["Endocrine", "Endocrine, nutritional and metabolic"],
  "11": ["Kidney", "Kidney and urinary tract"],
  "12": ["Male reproductive", "Male reproductive system"],
  "13": ["Female reproductive", "Female reproductive system"],
  "14": ["Pregnancy", "Pregnancy, childbirth and the puerperium"],
  "15": ["Newborn", "Newborns and neonates"],
  "16": ["Blood, immune", "Blood, blood-forming organs and immunologic"],
  "17": ["Myeloproliferative", "Myeloproliferative diseases and poorly differentiated neoplasms"],
  "18": ["Infectious", "Infectious and parasitic diseases"],
  "19": ["Mental", "Mental diseases and disorders"],
  "20": ["Alcohol, drug", "Alcohol or drug use and induced mental disorders"],
  "21": ["Injury, poisoning", "Injuries, poisonings and toxic effects of drugs"],
  "22": ["Burns", "Burns"],
  "23": ["Health status", "Factors influencing health status"],
  "24": ["Multiple trauma", "Multiple significant trauma"],
  "25": ["HIV", "HIV infections"],
  "": ["Unrelated O.R.", "O.R. procedures unrelated to principal diagnosis"],
};
export const POOL = {
  pacemaker: "pacemaker revision and replacement", "other-circulatory": "other circulatory O.R. procedures",
  "gyn-malignancy": "gynecologic malignancy", "spinal-fusion": "spinal fusion",
  "joint-revision-infection": "joint revision and infection",
};

/** Plain-words note for a DRG whose weight in one table is an estimate (drgs[code].est). */
export function estNote(d) {
  const fam = POOL[d.pool] ? `the ${POOL[d.pool]} family` : "its DRG family";
  switch (d.est) {
    case "pool27": return `Deleted for ${FY_TO}. Its ${FY_TO} weight is estimated from how ${fam}'s national average moved on CMS's own claims.`;
    case "pool26": return `New for ${FY_TO}. Its ${FY_FROM} weight is estimated from how ${fam}'s national average moved on CMS's own claims.`;
    case "succ": return `Retired before ${FY_FROM}; its cases now group to MS-DRG ${d.via}, whose weights are used for both years.`;
    case "v41": return `Retired before ${FY_FROM}; both weights are carried forward from its last published weight through ${fam}'s national averages.`;
    default: return "";
  }
}
/** Which side of a DRG's weight pair is estimated: [fy26, fy27]. */
export const estSides = (est) => est === "pool27" ? [false, true] : est === "pool26" ? [true, false] : est ? [true, true] : [false, false];
/** A printed figure, marked ≈ when it is an estimate (the only estimate mark on the page). */
export const est = (flag, v) => (flag ? "≈" : "") + v;
/** What ≈ means, in one sentence, wherever a list shows it without its own explanation. */
export const EST_KEY = "≈ marks an estimated weight, one CMS did not publish for that DRG and year.";
