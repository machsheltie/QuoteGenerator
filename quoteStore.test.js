import { describe, it, expect } from "vitest";
import {
  nextQuoteNumber,
  peekQuoteNumber,
  loadDraft,
  saveDraft,
  clearDraft,
  pushHistory,
  listHistory,
  HISTORY_LIMIT,
} from "./quoteStore.js";

// An in-memory stand-in for localStorage.
const makeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
};

// Storage that throws on every call, like a locked-down private window.
const makeThrowingStorage = () => ({
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("SecurityError");
  },
});

const quote = (n, extra = {}) => ({
  quoteNumber: n,
  customerName: "Pat",
  customerAddress: "1 Elm St",
  quoteDate: "2026-06-01",
  notes: "",
  items: [{ description: "Mowing", qty: "1", unitPrice: "40" }],
  totalCents: 4000,
  ...extra,
});

describe("nextQuoteNumber (I5)", () => {
  it("120 successive calls give 120 distinct, zero-padded, strictly increasing numbers", () => {
    const storage = makeStorage();
    const numbers = Array.from({ length: 120 }, () => nextQuoteNumber(storage, 2026));
    expect(new Set(numbers).size).toBe(120);
    numbers.forEach((n) => expect(n).toMatch(/^ALC-2026-\d{3}$/));
    const seqs = numbers.map((n) => Number(n.split("-")[2]));
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBeGreaterThan(seqs[i - 1]);
    expect(numbers[0]).toBe("ALC-2026-001");
    expect(numbers[119]).toBe("ALC-2026-120");
  });

  it("a new year starts again at 001 and the old year carries on where it was", () => {
    const storage = makeStorage();
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-001");
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-002");
    expect(nextQuoteNumber(storage, 2027)).toBe("ALC-2027-001");
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-003");
  });

  it("peekQuoteNumber shows the next number without using it up", () => {
    const storage = makeStorage();
    expect(peekQuoteNumber(storage, 2026)).toBe("ALC-2026-001");
    expect(peekQuoteNumber(storage, 2026)).toBe("ALC-2026-001");
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-001");
    expect(peekQuoteNumber(storage, 2026)).toBe("ALC-2026-002");
  });

  it("a corrupt stored counter recovers without throwing", () => {
    const storage = makeStorage({ "alc-quote:counter:2026": "abc" });
    expect(() => nextQuoteNumber(storage, 2026)).not.toThrow();
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-002");
  });

  it("a corrupt counter never reuses a number already in history", () => {
    const storage = makeStorage();
    pushHistory(storage, quote("ALC-2026-001"));
    pushHistory(storage, quote("ALC-2026-007"));
    storage.setItem("alc-quote:counter:2026", "abc");
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-008");
  });

  it("a counter that fell behind history (e.g. cleared) jumps past history", () => {
    const storage = makeStorage();
    pushHistory(storage, quote("ALC-2026-012"));
    storage.setItem("alc-quote:counter:2026", "3");
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-013");
  });

  it("history from another year does not move this year's number", () => {
    const storage = makeStorage();
    pushHistory(storage, quote("ALC-2025-090"));
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-001");
  });
});

describe("draft storage", () => {
  it("round-trips a draft and stamps schema version 1", () => {
    const storage = makeStorage();
    saveDraft(storage, quote("ALC-2026-001"));
    const draft = loadDraft(storage);
    expect(draft.v).toBe(1);
    expect(draft.customerName).toBe("Pat");
    expect(draft.items).toEqual([{ description: "Mowing", qty: "1", unitPrice: "40" }]);
    expect(JSON.parse(storage.getItem("alc-quote:draft")).v).toBe(1);
  });

  it("returns null when there is no draft, the JSON is corrupt, or the version is unknown", () => {
    expect(loadDraft(makeStorage())).toBeNull();
    expect(loadDraft(makeStorage({ "alc-quote:draft": "{not json" }))).toBeNull();
    expect(loadDraft(makeStorage({ "alc-quote:draft": JSON.stringify({ v: 99, customerName: "x" }) }))).toBeNull();
    expect(loadDraft(makeStorage({ "alc-quote:draft": "42" }))).toBeNull();
  });

  it("coerces wrong-typed fields to safe strings and drops junk line items", () => {
    const storage = makeStorage({
      "alc-quote:draft": JSON.stringify({ v: 1, customerName: 5, items: [null, { description: "A", qty: 2 }, "x"] }),
    });
    const draft = loadDraft(storage);
    expect(draft.customerName).toBe("");
    expect(draft.items).toEqual([{ description: "A", qty: "", unitPrice: "" }]);
  });

  it("clearDraft removes it", () => {
    const storage = makeStorage();
    saveDraft(storage, quote("ALC-2026-001"));
    clearDraft(storage);
    expect(loadDraft(storage)).toBeNull();
  });
});

describe("history", () => {
  it("lists newest first and re-saving the same number replaces the old entry", () => {
    const storage = makeStorage();
    pushHistory(storage, quote("ALC-2026-001"));
    pushHistory(storage, quote("ALC-2026-002"));
    pushHistory(storage, quote("ALC-2026-001", { customerName: "Pat (revised)" }));
    const list = listHistory(storage);
    expect(list.map((q) => q.quoteNumber)).toEqual(["ALC-2026-001", "ALC-2026-002"]);
    expect(list[0].customerName).toBe("Pat (revised)");
    expect(typeof list[0].savedAt).toBe("string");
  });

  it("keeps only the last 50 of 55 quotes", () => {
    const storage = makeStorage();
    for (let i = 1; i <= 55; i++) pushHistory(storage, quote(nextQuoteNumber(storage, 2026)));
    const list = listHistory(storage);
    expect(HISTORY_LIMIT).toBe(50);
    expect(list).toHaveLength(50);
    expect(list[0].quoteNumber).toBe("ALC-2026-055");
    expect(list[49].quoteNumber).toBe("ALC-2026-006");
  });

  it("corrupt history reads as empty and does not stop a new push", () => {
    const storage = makeStorage({ "alc-quote:history": "{{{" });
    expect(listHistory(storage)).toEqual([]);
    pushHistory(storage, quote("ALC-2026-001"));
    expect(listHistory(storage)).toHaveLength(1);
  });
});

describe("storage that throws (private window, quota, blocked)", () => {
  it("never throws and returns safe values from every function", () => {
    const storage = makeThrowingStorage();
    expect(() => saveDraft(storage, quote("ALC-2026-001"))).not.toThrow();
    expect(() => clearDraft(storage)).not.toThrow();
    expect(() => pushHistory(storage, quote("ALC-2026-001"))).not.toThrow();
    expect(() => listHistory(storage)).not.toThrow();
    expect(() => loadDraft(storage)).not.toThrow();
    expect(() => peekQuoteNumber(storage, 2026)).not.toThrow();
    expect(() => nextQuoteNumber(storage, 2026)).not.toThrow();
    expect(Array.isArray(listHistory(makeThrowingStorage()))).toBe(true);
    expect(loadDraft(makeThrowingStorage())).toBeNull();
    expect(nextQuoteNumber(makeThrowingStorage(), 2026)).toMatch(/^ALC-2026-\d{3}$/);
  });

  it("missing storage (null or undefined) is also safe", () => {
    // Reads come first: null and undefined share one in-memory bucket, so
    // anything written below would show up in later reads.
    expect(loadDraft(null)).toBeNull();
    expect(listHistory(null)).toEqual([]);
    for (const storage of [null, undefined]) {
      expect(() => saveDraft(storage, quote("ALC-2026-001"))).not.toThrow();
      expect(() => clearDraft(storage)).not.toThrow();
      expect(() => pushHistory(storage, quote("ALC-2026-001"))).not.toThrow();
      expect(nextQuoteNumber(storage, 2026)).toMatch(/^ALC-2026-\d{3}$/);
    }
  });

  it("still hands out distinct increasing numbers within the session", () => {
    const storage = makeThrowingStorage();
    const a = nextQuoteNumber(storage, 2026);
    const b = nextQuoteNumber(storage, 2026);
    expect(a).toBe("ALC-2026-001");
    expect(b).toBe("ALC-2026-002");
  });

  it("keeps the draft and history in memory for the session", () => {
    const storage = makeThrowingStorage();
    saveDraft(storage, quote("ALC-2026-001"));
    expect(loadDraft(storage).customerName).toBe("Pat");
    pushHistory(storage, quote("ALC-2026-001"));
    expect(listHistory(storage)).toHaveLength(1);
    // and the next number skips what history already holds
    expect(nextQuoteNumber(storage, 2026)).toBe("ALC-2026-002");
  });
});
