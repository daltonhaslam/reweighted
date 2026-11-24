// Arithmetic shared by every page, and by the tests (node imports this file directly).
// A "mix" is a flat array [drg, discharges, drg, discharges, ...] as stored in data/mix/*.json.

/** Kahan-Babuska sum, so totals match the Python pipeline (math.fsum) to the last digit shown. */
export function fsum(values) {
  let sum = 0, c = 0;
  for (const v of values) {
    const t = sum + v;
    c += Math.abs(sum) >= Math.abs(v) ? (sum - t) + v : (v - t) + sum;
    sum = t;
  }
  return sum + c;
}

export const drgKey = (n) => String(n).padStart(3, "0");

/**
 * Split a mix into rows (a DRG with a weight in both tables, with its fields) and `unpriced`, the [code, cases]
 * pairs without: the one rule for which DRGs can be priced.
 */
function splitMix(mix, drgs) {
  const rows = [], unpriced = [];
  for (let i = 0; i < mix.length; i += 2) {
    const code = drgKey(mix[i]), n = mix[i + 1], d = drgs[code];
    if (!d || d.w26 === undefined || d.w27 === undefined) { unpriced.push([code, n]); continue; }
    rows.push({ code, n, title: d.t, type: d.y, mdc: d.m, est: d.est || null, pool: d.pool || null,
      w26: +d.w26, w27: +d.w27, g26: +d.g26, g27: +d.g27, capped: d.u27 !== undefined });
  }
  return { rows, unpriced };
}

/**
 * Price one DRG mix under both tables.
 * Returns totals, `unpriced` (the [code, cases] pairs with no weight in one table or both), plus one row per DRG with its share of the change:
 *   dCmi = discharges x (FY27 weight - FY26 weight) / all priced discharges
 * so the rows' dCmi values add up to cmi27 - cmi26 exactly. When nothing has a weight: {cases: 0, unpriced, rows: []}.
 */
export function priceMix(mix, drgs) {
  const { rows, unpriced } = splitMix(mix, drgs);
  const cases = rows.reduce((a, r) => a + r.n, 0);
  if (!cases) return { cases: 0, unpriced, rows: [] };
  const mean = (f) => fsum(rows.map((r) => r.n * f(r))) / cases;
  const total26 = fsum(rows.map((r) => r.n * r.w26));
  for (const r of rows) {
    r.share = r.n / cases;
    r.dCmi = r.n * (r.w27 - r.w26) / cases;
    r.dDays = r.n * (r.g27 - r.g26);
    r.wPct = r.w27 / r.w26 - 1;
  }
  return {
    cases, unpriced, rows,
    cmi26: mean((r) => r.w26), cmi27: mean((r) => r.w27),
    g26: mean((r) => r.g26), g27: mean((r) => r.g27),
    estShare: fsum(rows.filter((r) => r.est).map((r) => r.n * r.w26)) / total26,
  };
}

/** The n rows that pull the index down hardest and the n that push it up hardest, each largest first. */
export function topMovers(rows, n) {
  return {
    down: rows.filter((r) => r.dCmi < 0).sort((a, b) => a.dCmi - b.dCmi).slice(0, n),
    up: rows.filter((r) => r.dCmi > 0).sort((a, b) => b.dCmi - a.dCmi).slice(0, n),
  };
}

/** Turn hospitals.json ({cols, rows}) into objects, adding the derived figures pages need. */
export function hospitalRecords(file) {
  return file.rows.map((row) => {
    const h = {};
    file.cols.forEach((c, i) => { h[c] = row[i]; });
    h.cmsPct = h.cmi43 && h.cmi44 ? h.cmi44 / h.cmi43 - 1 : null;      // CMS's own reset effect, FY 2025 claims
    h.coverage = h.vis24 && h.tot24 ? Math.min(1, h.vis24 / h.tot24) : null; // share of discharges the public mix shows
    h.anchorGap = h.p26 && h.anchor ? h.p26 / h.anchor - 1 : null;     // public-mix CMI vs CMS CMI, both FY 2026 weights
    return h;
  });
}

/** Dollars at stake: CMI points x Medicare cases x payment per unit of weight. */
export const dollars = (cmiPoints, cases, rate) => cmiPoints * cases * rate;

const NUM = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;   // any number, thousands commas allowed
const SLASH = /(?<=[ \t])\/(?=[ \t])/;           // a slash with space on both sides (lookarounds, so a long run of spaces stays linear)
const INT = /^(\d{1,3}(,\d{3})+|\d+)(\.0+)?$/;    // a whole number ("120", "1,201", "120.0")
const DRG_WORD = /^"?(?:MS-?)?DRG"?[\s:#-]*(?=\d)/i; // a leading "DRG", "MS-DRG 064", "DRG: 470"
// a DRG, spaces and a thousands-grouped count ("871 1,234"): a slash piece that is one pair (isPair)
const GROUPED = /^(\d{1,3}) +(\d{1,3}(?:,\d{3})+)(?:\.0+)?$/;
// a whole number with thousands commas, as a line's last space-separated token ("1,234", "120,871.0")
const GROUPED_LAST = /\s(\d{1,3}(?:,\d{3})+)(?:\.0+)?$/;
// a thousands-grouped-looking number after a space, anywhere in the line ("470, 120,120")
const SPACED_GROUP = /\s\d{1,3}(?:,\d{3})+(?!\d)/;

/** The numbers in a piece of text, decimals counted once ("12.0" is one number). */
const numbers = (s) => (s.match(/\d+(\.\d+)?/g) || []).length;

/**
 * One line's DRG and whole-number case count, or null when it cannot be read with confidence. In columns (tab,
 * comma, semicolon) exactly one whole number may follow the DRG; decimals (a weight) and text (a title) are passed
 * over, and a line with two different whole numbers ("470,12,345", or cases beside days) is not guessed at. A
 * space-separated line that carries words (a title, which can hold a number of its own: "> 96 HOURS") must end in
 * the count. A space-separated line whose only commas are in its last token, a whole number with thousands commas
 * ("871 1,234", "871 SEPTICEMIA W MCC 1,234"), is read by spaces with that comma inside the count, where "291,120"
 * (no space) is two columns; the third element of the result is then that token, which parseMix lists back as an
 * assumption ("291 120,871" may be 120 cases and a stray column). A comma-column line with a field that ends in a
 * number after a space ("470,120 1,234") is not guessed at: the comma may have split a grouped count. Quotes are
 * read per line.
 */
function readLine(line) {
  const quoted = [];
  const bare = line.replace(DRG_WORD, "").replace(/"([^"]*)"/g, (_, q) => { quoted.push(q); return "\u0000" + (quoted.length - 1); });
  const last = !/[\t;]/.test(bare) && bare.match(GROUPED_LAST);
  const grouped = last && last[0].split(",").length === bare.split(",").length ? last[1] : null;   // no comma before it
  const sep = grouped ? null : /\t/.test(bare) ? /\t/ : /;/.test(bare) ? /;/ : /,/.test(bare) ? /,/ : null;
  const raw = bare.split(sep || /\s+/);
  // comma columns where a field ends in a number after a space ("470,120 1,234", "470,MAJOR JOINT 1,234"), or where a
  // grouped-looking number follows a space ("470, 120,120", "470, 1,234 cases"): the comma may have split a
  // thousands-grouped count, or be one, so the line is not guessed at (quoted fields are placeholders here)
  if (sep && sep.source === "," && (raw.slice(1).some((f) => /\S\s+\d+\s*$/.test(f)) || SPACED_GROUP.test(bare))) return null;
  const fields = raw.map((f) => f.trim().replace(/^\u0000(\d+)$/, (_, k) => quoted[+k]).trim());
  const drg = (fields[0] || "").match(/^(\d{1,3})$/);
  const rest = fields.slice(1).filter(Boolean);
  const value = (f) => Number(f.replace(/,/g, ""));
  const ints = rest.filter((f) => INT.test(f)).map(value);
  let n = NaN;
  if (!sep && rest.some((f) => !NUM.test(f))) {
    const last = rest[rest.length - 1];          // words present: the count is the last token
    if (INT.test(last)) n = value(last);
  } else if (new Set(ints).size === 1) {
    n = ints[0];                                 // columns: exactly one whole number after the DRG
  }
  return drg && n > 0 ? [+drg[1], n, grouped] : null;
}

/**
 * A clean DRG-and-count pair: exactly two numbers (a count with thousands commas after a space, "871 1,234", is
 * one), and the line reader takes them as a DRG and its count.
 */
const isPair = (piece) => {
  const t = piece.trim();
  return (numbers(t) === 2 || GROUPED.test(t.replace(DRG_WORD, ""))) && readLine(t) !== null;
};

/**
 * One pasted line as the lines it stands for, or null: listed back, never priced. A spaced slash outside quotes
 * (SLASH) splits the line only when every piece it leaves is a clean DRG-and-count pair ("291 120 / 871 90"; a
 * blank piece from a trailing slash is dropped). Otherwise the line is read whole only when it holds two numbers
 * or fewer, one DRG and one count at most ("470 / 12", "470 / 12.0", "470 HIP / KNEE 12", a "DRG / Cases" header);
 * the line reader then decides. Any other slash line ("470 / 12 / 9", "291 120 / 871") is null. Quotes are split
 * off first, in one pass, so a long paste stays linear.
 */
function slashLines(line) {
  const out = [""];
  line.split('"').forEach((part, i) => {
    const q = i ? '"' : "";
    if (i % 2) { out[out.length - 1] += q + part; return; }   // inside quotes: kept whole
    const pieces = part.split(SLASH);
    out[out.length - 1] += q + pieces[0];
    for (let k = 1; k < pieces.length; k++) out.push(pieces[k]);
  });
  if (out.length === 1) return out;
  const pieces = out.filter((s) => s.trim());
  if (pieces.length && pieces.every(isPair)) return pieces;
  return numbers(line) <= 2 ? [line] : null;
}

/**
 * Parse a pasted DRG volume list: one DRG and its whole-number case count per line, separated by a tab,
 * comma, semicolon or spaces (readLine). Returns {mix, skipped, assumed}; skipped lists every line that could not
 * be read with confidence; assumed lists each priced line whose count was read with a comma taken as a thousands
 * separator in a space-separated line, as {line, count} ("871 1,234", "1,234"), so the page can say so. A first line with no digits is a header. A slash with space on both sides, outside quotes,
 * is a line break when it separates clean DRG-and-count pairs, so "291 120 / 871 90" is two lines and
 * "470 / 12" one; any other slash line is skipped (slashLines). "W/O" and a quoted title ("HIP / KNEE") are
 * not split.
 */
export function parseMix(text) {
  const tally = new Map(), skipped = [], assumed = [];
  const lines = [], unsure = new Set();   // unsure: the index of each line slashLines would not guess at
  for (const raw of text.split(/\r?\n/)) {
    const parts = slashLines(raw);
    if (!parts) unsure.add(lines.length);
    for (const l of parts || [raw]) if (l.trim()) lines.push(l.trim());
  }
  lines.forEach((line, i) => {
    if (i === 0 && !/\d/.test(line)) return;
    const read = unsure.has(i) ? null : readLine(line);
    if (!read) { skipped.push(line); return; }
    tally.set(read[0], (tally.get(read[0]) || 0) + read[1]);
    if (read[2]) assumed.push({ line, count: read[2] });
  });
  const mix = [];
  for (const [code, n] of tally) mix.push(code, n);
  return { mix, skipped, assumed };
}
