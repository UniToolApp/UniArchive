// Usage: npm run bump 1.0.1 — writes the version to package.json, tauri.conf.json and Cargo.toml
// (Cargo.lock follows on the next cargo build). Add a "## v1.0.1" section to CHANGELOG.md too.
import { readFileSync, writeFileSync } from "node:fs";

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v ?? "")) {
  console.error("usage: npm run bump X.Y.Z");
  process.exit(1);
}
const edit = (path, fn) => writeFileSync(path, fn(readFileSync(path, "utf8")));
edit("package.json", (s) => s.replace(/"version": "[^"]+"/, `"version": "${v}"`));
edit("src-tauri/tauri.conf.json", (s) => s.replace(/"version": "[^"]+"/, `"version": "${v}"`));
edit("src-tauri/Cargo.toml", (s) => s.replace(/^version = "[^"]+"/m, `version = "${v}"`));
edit("src-tauri/Cargo.lock", (s) => s.replace(/(name = "uniarchive"\nversion = ")[^"]+"/, `$1${v}"`));
if (!readFileSync("CHANGELOG.md", "utf8").includes(`## v${v}`)) console.warn(`Remember to add "## v${v}" to CHANGELOG.md`);
console.log(`Version set to ${v}`);
