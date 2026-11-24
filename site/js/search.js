// The hospital search: an ARIA combobox (input) over a listbox of matches, ported from r2.js.
// Up and Down move the active option, Enter picks it, Escape closes the list. A click or tap picks too.
import { find } from "./report.js";
import { esc, placeLine } from "./fmt.js";

const MAX = 8;

/** Wire the combobox `input` to the listbox `list`; `pick(ccn)` is called with the chosen hospital. */
export function wireSearch(input, list, pick) {
  let hits = [], cur = -1;
  const close = () => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const paint = () => {
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === cur)));
    if (cur < 0) return input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-activedescendant", "qo" + cur);
    list.children[cur].scrollIntoView({ block: "nearest" });
  };
  function suggest() {
    const v = input.value.trim();
    if (!v) return close();
    hits = find(v, MAX);
    cur = hits.length ? 0 : -1;
    list.innerHTML = hits.length
      ? hits.map((h, i) => `<li role="option" id="qo${i}" data-ccn="${esc(h.ccn)}" aria-selected="false">${esc(h.name)}<small>${esc(placeLine(h))}</small></li>`).join("")
      : `<li role="option" aria-disabled="true" class="none">No match. Try a shorter name, the town, or the six-digit CMS number.</li>`;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    paint();
  }
  const choose = (ccn) => { close(); input.blur(); pick(ccn); };

  input.addEventListener("input", suggest);
  input.addEventListener("focus", () => input.select());
  input.addEventListener("blur", () => setTimeout(close, 150));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) return suggest();
      if (!hits.length) return;
      cur = (cur + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
      paint();
    } else if (e.key === "Enter") {
      if (!list.hidden && hits[cur]) { e.preventDefault(); choose(hits[cur].ccn); }
    } else if (e.key === "Escape") close();
  });
  // mousedown would blur the input before the click lands; the click (not pointerdown) picks, so a
  // finger scrolling the list on a phone does not choose whatever it first touched
  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => { const li = e.target.closest("[data-ccn]"); if (li) choose(li.dataset.ccn); });
}
