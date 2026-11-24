// Copy the self-hosted fonts from node_modules into site/fonts/ with versioned names, plus their OFL license.
//   npm i && node tools/fonts.mjs
// Bump the -v1 suffix (here and in site/css/site.css) when the files change: /fonts/ is served immutable.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const mods = join(root, "node_modules");
const out = join(root, "site", "fonts");
const V = "v1";

const SPECTRAL = join(mods, "@fontsource", "spectral");
const KARLA = join(mods, "@fontsource-variable", "karla");
const files = [
  [join(SPECTRAL, "files", "spectral-latin-400-normal.woff2"), `spectral-400-${V}.woff2`],
  [join(SPECTRAL, "files", "spectral-latin-400-italic.woff2"), `spectral-400-italic-${V}.woff2`],
  [join(SPECTRAL, "files", "spectral-latin-500-normal.woff2"), `spectral-500-${V}.woff2`],
  [join(SPECTRAL, "files", "spectral-latin-600-normal.woff2"), `spectral-600-${V}.woff2`],
  [join(KARLA, "files", "karla-latin-wght-normal.woff2"), `karla-${V}.woff2`],
];

mkdirSync(out, { recursive: true });
for (const [from, name] of files) {
  copyFileSync(from, join(out, name));
  console.log("fonts/" + name);
}

const license = (dir, label) => {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  return `${label}, from ${pkg.name} ${pkg.version}:\n\n${readFileSync(join(dir, "LICENSE"), "utf8").trim()}\n`;
};
writeFileSync(join(out, "LICENSE.txt"),
  "Fonts in this folder are open-source, used under the SIL Open Font License 1.1.\n\n" +
  license(SPECTRAL, `Spectral (spectral-*-${V}.woff2)`) + "\n" + "-".repeat(72) + "\n\n" +
  license(KARLA, `Karla (karla-${V}.woff2)`));
console.log("fonts/LICENSE.txt");
