import { describe, expect, it } from "vitest";
import { cmpVersion, notesOf } from "../lib/version";
import { daysBetween, normalize } from "../lib/cn";
import { dictionaries } from "../lib/i18n";
import { nextNumber, newDoc } from "../lib/store";

describe("versions", () => {
  it("compares dotted versions", () => {
    expect(cmpVersion("1.2.0", "1.10.0")).toBe(-1);
    expect(cmpVersion("v2.0.0", "1.9.9")).toBe(1);
    expect(cmpVersion("1.0", "1.0.0")).toBe(0);
  });
  it("keeps release notes above the install marker", () => {
    expect(notesOf("أ\nب\n<!-- install -->\n| x |")).toBe("أ\nب");
  });
});

describe("arabic search", () => {
  it("normalises hamza, taa marbuta, diacritics and Arabic digits", () => {
    expect(normalize("أَمرٌ جامعيّة ١٢")).toBe(normalize("امر جامعيه 12"));
  });
  it("counts days", () => {
    expect(daysBetween("2026-01-01", "2026-01-31")).toBe(30);
  });
});

describe("translations", () => {
  it("has the same keys in Arabic and English, none empty", () => {
    const ar = Object.keys(dictionaries.ar).sort();
    const en = Object.keys(dictionaries.en).sort();
    expect(en).toEqual(ar);
    for (const k of ar) {
      expect((dictionaries.ar as Record<string, string>)[k]).not.toBe("");
      expect((dictionaries.en as Record<string, string>)[k]).not.toBe("");
    }
  });
});

describe("numbering", () => {
  it("continues the highest number of this year and kind", () => {
    const y = new Date().getFullYear();
    const docs = [
      newDoc("incoming", { number: "و/7", date: `${y}-02-01` }),
      newDoc("incoming", { number: "و/12", date: `${y}-03-01` }),
      newDoc("outgoing", { number: "ص/40", date: `${y}-03-01` }),
      newDoc("incoming", { number: "و/99", date: `${y - 1}-03-01` }),
    ];
    expect(nextNumber(docs, "incoming", "و/")).toBe("و/13");
    expect(nextNumber(docs, "outgoing", "ص/")).toBe("ص/41");
    expect(nextNumber([], "incoming", "و/")).toBe("و/1");
  });
});
