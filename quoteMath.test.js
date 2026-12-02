import { describe, it, expect } from "vitest";
import {
  parseMoneyToCents,
  parseQtyToHundredths,
  lineCents,
  formatMoney,
  formatQty,
  getValidLines,
  getTotalCents,
  getRowIssues,
  clampMoneyInput,
  clampQtyInput,
  MAX_PRICE_CENTS,
} from "./quoteMath.js";

// Small seeded PRNG (mulberry32) so the property test is reproducible.
const seeded = (seed) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// "$1,234.56" -> 123456 (reads what a person sees on the page).
const centsFromDisplay = (s) => Math.round(parseFloat(s.replace(/[$,]/g, "")) * 100);

describe("rounding (I3)", () => {
  it("two lines of 1 x $0.125 print 0.13 and 0.13 and total 0.26", () => {
    const items = [
      { description: "A", qty: "1", unitPrice: "0.125" },
      { description: "B", qty: "1", unitPrice: "0.125" },
    ];
    const lines = getValidLines(items);
    expect(lines.map((l) => formatMoney(l.lineCents))).toEqual(["$0.13", "$0.13"]);
    expect(formatMoney(getTotalCents(lines))).toBe("$0.26");
  });

  it("rounds each line once, half away from zero, from integer cents", () => {
    expect(lineCents(250, 1250)).toBe(3125); // 2.5 x $12.50
    expect(lineCents(50, 1)).toBe(1); // 0.5 x 1c = 0.5c -> 1c
    expect(lineCents(33, 1)).toBe(0); // 0.33 x 1c -> 0c
    expect(lineCents(100, 999)).toBe(999);
  });

  it("the displayed lines always sum exactly to the displayed total (200 seeded random quotes)", () => {
    const rand = seeded(20261202);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    for (let n = 0; n < 200; n++) {
      const rows = 1 + Math.floor(rand() * 12);
      const items = [];
      for (let r = 0; r < rows; r++) {
        const dollars = Math.floor(rand() * 5000);
        const decimals = pick(["", ".5", ".05", ".125", ".375", ".995", ".01", ".99", ".005"]);
        items.push({
          description: rand() < 0.15 ? "" : `Line ${r}`,
          qty: pick(["1", "2", "3", "0.5", "1.25", "2.75", "10", "0.33", "7.07"]),
          unitPrice: `${dollars}${decimals}`,
        });
      }
      const lines = getValidLines(items);
      const shownLines = lines.map((l) => centsFromDisplay(formatMoney(l.lineCents)));
      const shownTotal = centsFromDisplay(formatMoney(getTotalCents(lines)));
      expect(shownLines.reduce((a, b) => a + b, 0)).toBe(shownTotal);
    }
  });
});

describe("parseMoneyToCents", () => {
  it("accepts '0', '0.5', '.50' and '1,200.00' (integer cents)", () => {
    expect(parseMoneyToCents("0")).toBe(0);
    expect(parseMoneyToCents("0.5")).toBe(50);
    expect(parseMoneyToCents(".50")).toBe(50);
    expect(parseMoneyToCents("1,200.00")).toBe(120000);
    expect(parseMoneyToCents("  75 ")).toBe(7500);
    expect(parseMoneyToCents("$450")).toBe(45000);
  });

  it("rounds more than 2 decimals to the cent, half away from zero, without float error", () => {
    expect(parseMoneyToCents("0.125")).toBe(13);
    expect(parseMoneyToCents("1.005")).toBe(101);
    expect(parseMoneyToCents("0.124")).toBe(12);
  });

  it("rejects negative, NaN, empty, 'abc' and values of 1e9 or more", () => {
    for (const bad of ["-5", "-0.01", "NaN", "", "   ", "abc", "1e9", "1e5", "1000000000", "999999999.999", "12abc", "1.2.3", ".", "Infinity", null, undefined, 5, NaN]) {
      expect(parseMoneyToCents(bad), String(bad)).toBeNull();
    }
    expect(parseMoneyToCents("999999999.99")).toBe(MAX_PRICE_CENTS - 1);
  });
});

describe("parseQtyToHundredths", () => {
  it("accepts non-negative numbers with up to 2 decimals", () => {
    expect(parseQtyToHundredths("1")).toBe(100);
    expect(parseQtyToHundredths("2.5")).toBe(250);
    expect(parseQtyToHundredths(".25")).toBe(25);
    expect(parseQtyToHundredths("0")).toBe(0);
  });
  it("rejects blank, negative, junk, more than 2 decimals and absurd sizes", () => {
    for (const bad of ["", "  ", "-1", "abc", "1.234", "1e3", "100000", "1,5", null, undefined]) {
      expect(parseQtyToHundredths(bad), String(bad)).toBeNull();
    }
  });
});

describe("formatMoney", () => {
  it("formats integer cents with a dollar sign and thousands separators", () => {
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(5)).toBe("$0.05");
    expect(formatMoney(120000)).toBe("$1,200.00");
    expect(formatMoney(123456789)).toBe("$1,234,567.89");
  });
  it("never prints exponent notation, even for huge or odd values", () => {
    for (const v of [1e21, 1e23, 1.5e30, Number.MAX_SAFE_INTEGER, 1e100]) {
      expect(formatMoney(v), String(v)).not.toMatch(/e/i);
    }
    expect(formatMoney(NaN)).toBe("$0.00");
    expect(formatMoney(Infinity)).toBe("$0.00");
    expect(formatMoney(undefined)).toBe("$0.00");
  });
});

describe("formatQty", () => {
  it("prints whole numbers plainly and trims trailing zeros", () => {
    expect(formatQty(100)).toBe("1");
    expect(formatQty(250)).toBe("2.5");
    expect(formatQty(125)).toBe("1.25");
    expect(formatQty(5)).toBe("0.05");
  });
});

describe("getValidLines (I2)", () => {
  it("excludes a row with a price and no description", () => {
    const items = [
      { description: "", qty: "1", unitPrice: "450" },
      { description: "Mowing", qty: "1", unitPrice: "40" },
    ];
    const lines = getValidLines(items);
    expect(lines).toHaveLength(1);
    expect(lines[0].description).toBe("Mowing");
    expect(getTotalCents(lines)).toBe(4000);
  });

  it("excludes whitespace-only descriptions, zero or blank qty, and invalid prices", () => {
    const items = [
      { description: "   ", qty: "1", unitPrice: "10" },
      { description: "Zero qty", qty: "0", unitPrice: "10" },
      { description: "Blank qty", qty: "", unitPrice: "10" },
      { description: "Negative qty", qty: "-2", unitPrice: "10" },
      { description: "Negative price", qty: "1", unitPrice: "-10" },
      { description: "Blank price", qty: "1", unitPrice: "" },
      { description: "Junk price", qty: "1", unitPrice: "abc" },
      { description: "Good", qty: "2", unitPrice: "10" },
    ];
    expect(getValidLines(items).map((l) => l.description)).toEqual(["Good"]);
  });

  it("is empty for the default blank quote", () => {
    expect(getValidLines([{ description: "", qty: "1", unitPrice: "" }])).toEqual([]);
    expect(getTotalCents([])).toBe(0);
  });

  it("excludes a line whose amount would be too large to print safely", () => {
    const items = [{ description: "Huge", qty: "99999.99", unitPrice: "999999999.99" }];
    expect(getValidLines(items)).toEqual([]);
  });

  it("carries a display quantity and cents for each line", () => {
    const [line] = getValidLines([{ description: " Edging ", qty: "2.50", unitPrice: "12.5" }]);
    expect(line).toMatchObject({ description: "Edging", qty: "2.5", unitCents: 1250, lineCents: 3125 });
  });
});

describe("getRowIssues", () => {
  it("warns about a price with no description", () => {
    const issues = getRowIssues({ description: "", qty: "1", unitPrice: "450" });
    expect(issues.warning).toMatch(/description/i);
  });
  it("flags a blank qty as an error, not a silent zero", () => {
    expect(getRowIssues({ description: "A", qty: "", unitPrice: "5" }).qty).toMatch(/quantity/i);
  });
  it("flags a negative qty and a negative price", () => {
    expect(getRowIssues({ description: "A", qty: "-1", unitPrice: "5" }).qty).toMatch(/negative|0/i);
    expect(getRowIssues({ description: "A", qty: "1", unitPrice: "-5" }).price).toMatch(/negative|price/i);
  });
  it("flags a described row with no price, but leaves a fully blank row alone", () => {
    expect(getRowIssues({ description: "A", qty: "1", unitPrice: "" }).price).toMatch(/price/i);
    expect(getRowIssues({ description: "", qty: "1", unitPrice: "" })).toEqual({});
  });
  it("reports nothing for a good row", () => {
    expect(getRowIssues({ description: "A", qty: "1", unitPrice: "0.75" })).toEqual({});
  });
});

describe("clamp on blur", () => {
  it("clears a negative or junk price and keeps a good one as typed", () => {
    expect(clampMoneyInput("-5")).toBe("");
    expect(clampMoneyInput("abc")).toBe("");
    expect(clampMoneyInput(" 0.75 ")).toBe("0.75");
    expect(clampMoneyInput("0")).toBe("0");
  });
  it("clears a negative or junk qty, and rounds extra decimals to 2", () => {
    expect(clampQtyInput("-3")).toBe("");
    expect(clampQtyInput("x")).toBe("");
    expect(clampQtyInput("1.234")).toBe("1.23");
    expect(clampQtyInput("2")).toBe("2");
  });
});
