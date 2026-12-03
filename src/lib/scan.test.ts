import { describe, expect, it } from "vitest";
import { buildPdf } from "./scan";

describe("buildPdf", () => {
  it("writes a valid xref for each page", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const blob = buildPdf([
      { jpeg, px: { w: 10, h: 20 }, pt: { w: 595.3, h: 841.9 } },
      { jpeg, px: { w: 20, h: 10 }, pt: { w: 841.9, h: 595.3 } },
    ]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Count 2");
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
    const rows = text.slice(xrefAt).split("\n").slice(3, 3 + 8);
    rows.forEach((r, i) => {
      const off = Number(r.slice(0, 10));
      expect(text.slice(off).startsWith(`${i + 1} 0 obj`)).toBe(true);
    });
  });
});
