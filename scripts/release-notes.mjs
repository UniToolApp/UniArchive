// Release body: the Arabic CHANGELOG section, the <!-- install --> marker, and a bilingual download table.
import { readFileSync } from "node:fs";

const v = process.argv[2];
const md = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
const lines = [];
let take = false;
for (const line of md.split(/\r?\n/)) {
  if (line.startsWith("## ")) {
    if (take) break;
    take = line.slice(3).trim().replace(/^\[?v?/, "").startsWith(v);
    continue;
  }
  if (take) lines.push(line);
}
const notes = lines.join("\n").trim() || "تحسينات وإصلاحات.";
const exe = `UniArchive_${v}_x64-setup.exe`;
const msi = `UniArchive_${v}_x64_en-US.msi`;
console.log(`${notes}

<!-- install -->

| | العربية | English |
|---|---|---|
| **${exe}** | المثبّت المقترح (عربي / إنكليزي) | Recommended installer (Arabic / English) |
| ${msi} | حزمة MSI للمؤسسات | MSI package for IT deployment |
| SHA256SUMS.txt | بصمات التحقق من سلامة الملفات | Checksums to verify the files |

البرنامج يتحدث تلقائياً من داخله (الإعدادات ← التحديثات). · The app updates itself (Settings → Updates).`);
