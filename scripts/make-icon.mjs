// Draws the UniArchive icon in the Uni family recipe (UniOMR icon file, section 1):
// same emerald tile, mint glow, bevel edge, shadowed cream paper and gold band;
// the app's own marks are four deep-green folders filed into a register (right side, Arabic first).
// Writes public/icon.svg (1024 canvas), public/app-mark.svg (tile only) and the splash copy in index.html.
// Run: node scripts/make-icon.mjs   then   node scripts/render-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";

const ROWS = [380, 500, 620, 740];

const folder = (cy, attrs = "") => {
  const x = 628, y = cy - 32;
  return `<g${attrs}><rect x="${x}" y="${y}" width="40" height="22" rx="8" fill="#0f4a31"/><rect x="${x}" y="${y + 10}" width="84" height="54" rx="11" fill="#0f4a31"/></g>`;
};
const lines = (cy) =>
  `<rect x="300" y="${cy - 20}" width="292" height="16" rx="8" fill="#a9bdb2"/><rect x="412" y="${cy + 10}" width="180" height="14" rx="7" fill="#a9bdb2" opacity=".55"/>`;

const defs = (p) =>
  `<linearGradient id="${p}bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f7250"/><stop offset=".55" stop-color="#0f4a31"/><stop offset="1" stop-color="#06261a"/></linearGradient>` +
  `<radialGradient id="${p}gl" cx=".3" cy=".22" r=".85"><stop offset="0" stop-color="#6be0a6" stop-opacity=".42"/><stop offset=".5" stop-color="#2e9e6a" stop-opacity=".07"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>` +
  `<linearGradient id="${p}go" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3cc"/><stop offset=".35" stop-color="#f1cf7b"/><stop offset=".72" stop-color="#c8963a"/><stop offset="1" stop-color="#8a5f1d"/></linearGradient>` +
  `<linearGradient id="${p}ed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></linearGradient>` +
  `<filter id="${p}sh" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity=".45"/></filter>`;

/** animated = splash copy: the paper group gets class "sheet", every folder class "f" with its own delay and origin. */
const body = (p, animated) =>
  `<rect x="64" y="64" width="896" height="896" rx="200" fill="url(#${p}bg)"/>` +
  `<rect x="64" y="64" width="896" height="896" rx="200" fill="url(#${p}gl)"/>` +
  `<rect x="66" y="66" width="892" height="892" rx="198" fill="none" stroke="url(#${p}ed)" stroke-width="4"/>` +
  `<g${animated ? ' class="sheet"' : ""}>` +
  `<g filter="url(#${p}sh)"><rect x="262" y="196" width="500" height="632" rx="46" fill="#fbfaf5"/></g>` +
  `<path d="M308 196h408a46 46 0 0 1 46 46v42H262v-42a46 46 0 0 1 46-46z" fill="url(#${p}go)"/>` +
  ROWS.map(lines).join("") +
  ROWS.map((r, i) => folder(r, animated ? ` class="f" style="animation-delay:${520 + 130 * i}ms;transform-origin:670px ${r}px"` : "")).join("") +
  `</g>`;

export const iconSvg = (viewBox = "0 0 1024 1024", p = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><defs>${defs(p)}</defs>${body(p, false)}</svg>\n`;

writeFileSync("public/icon.svg", iconSvg());
writeFileSync("public/app-mark.svg", iconSvg("64 64 896 896"));

const mark = (p, cls, animated) =>
  `<svg class="${cls}" viewBox="64 64 896 896" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${defs(p)}</defs>${body(p, animated)}</svg>`;
let html = readFileSync("index.html", "utf8");
html = html
  .replace(/<!-- splash-mark -->[\s\S]*?<!-- \/splash-mark -->/, `<!-- splash-mark -->${mark("s", "mark", true)}<!-- /splash-mark -->`)
  .replace(/<!-- bye-mark -->[\s\S]*?<!-- \/bye-mark -->/, `<!-- bye-mark -->${mark("b", "mark", false)}<!-- /bye-mark -->`);
writeFileSync("index.html", html);
console.log("icon.svg, app-mark.svg and the splash/close marks written");
