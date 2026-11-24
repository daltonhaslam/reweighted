// Severity tiers. A base DRG split by severity ("with MCC", "with CC", "without CC/MCC" and so on) is a
// family; a step is the weight one tier carries over the tier below it, under each table. No DOM here:
// the tests import this file directly.
import { drgTitle, delta } from "./fmt.js";

/** Tier codes in drgs.json, top to bottom within a family. */
const ORDER = { M: 0, X: 0, C: 1, W: 1, N: 2 };
export const TIER = { M: "with MCC", C: "with CC", N: "without CC/MCC", X: "with CC/MCC", W: "without MCC" };
/** A step is named for the tier on top of it. */
export const STEP = { M: "MCC step", X: "CC/MCC step", C: "CC step" };

export const SHOW = 12;   // families listed before "show all"
export const NAT = 8;     // families in the national list

/** The family's own name: the title its members share, without the severity words. */
function baseName(titles) {
  let s = titles.reduce((p, t) => { let i = 0; while (i < p.length && p[i] === t[i]) i++; return p.slice(0, i); });
  // the shared part can stop inside a word ("WITH" against "WITHOUT"): cut back to the last whole word
  if (titles.some((t) => t.length > s.length && t[s.length] !== " ")) s = s.slice(0, s.lastIndexOf(" ") + 1);
  s = s.trim().replace(/(?:[\s,]+(?:WITH|WITHOUT|W|AND|OR))+$/, "").replace(/[\s,]+$/, "");
  return drgTitle(s || titles[0]);
}

/**
 * Every severity family in drgs.json (members carry `fam` and `tier`), in family order:
 * [{ fam, name, members: [{code, tier, w26, w27}] top tier first, steps: [{upper, lower, w26, w27}] }]
 * where a member's w26 and w27 are its weights and a step's are the upper member's weight minus the lower
 * member's, under each table. A family carries what it takes to draw it (parts.ladder), so drawing needs no lookup.
 */
export function familySteps(drgs) {
  const fams = new Map();
  for (const [code, d] of Object.entries(drgs)) {
    if (!d.fam || !d.tier) continue;
    if (!fams.has(d.fam)) fams.set(d.fam, []);
    fams.get(d.fam).push({ code, tier: d.tier, w26: +d.w26, w27: +d.w27 });
  }
  return [...fams].sort(([a], [b]) => a.localeCompare(b)).map(([fam, members]) => {
    members.sort((a, b) => ORDER[a.tier] - ORDER[b.tier] || a.code.localeCompare(b.code));
    const steps = [];
    for (let i = 0; i + 1 < members.length; i++) {
      const up = members[i], lo = members[i + 1];
      steps.push({ upper: members[i].code, lower: members[i + 1].code,
        w26: delta(lo.w26, up.w26), w27: delta(lo.w27, up.w27) });
    }
    return { fam, name: baseName(members.map((m) => drgs[m.code].t)), members, steps };
  });
}

/** How one step moved: change in weight (exact at 4 decimals) and percent, null when it started at zero. */
export const stepMove = (s) => ({ d: delta(s.w26, s.w27), p: s.w26 > 0 ? s.w27 / s.w26 - 1 : null });
