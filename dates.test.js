import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  LOUISVILLE_TZ,
  todayLouisvilleISO,
  isoDateOrToday,
  formatDateOnly,
  addDays,
} from "./dates.js";

// Pin the clock for every test. Only Date is faked, so timers keep working.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("todayLouisvilleISO (alc-u3a)", () => {
  it("uses America/Louisville as the calendar zone", () => {
    expect(LOUISVILLE_TZ).toBe("America/Louisville");
  });

  it("2026-12-02T03:30Z is still Dec 1 in Louisville (UTC-5)", () => {
    expect(todayLouisvilleISO(new Date("2026-12-02T03:30:00Z"))).toBe("2026-12-01");
  });

  it("2026-06-03T00:30Z is still Jun 2 in Louisville (8:30 pm EDT, UTC-4)", () => {
    expect(todayLouisvilleISO(new Date("2026-06-03T00:30:00Z"))).toBe("2026-06-02");
  });

  it("2026-12-31T23:00 at UTC-5 is Dec 31 in Louisville", () => {
    expect(todayLouisvilleISO(new Date("2026-12-31T23:00:00-05:00"))).toBe("2026-12-31");
  });

  it("DST start day 2026-03-08: 00:30 and 23:30 local both give Mar 8", () => {
    // 00:30 EST (UTC-5) on Mar 8
    expect(todayLouisvilleISO(new Date("2026-03-08T05:30:00Z"))).toBe("2026-03-08");
    // 23:30 EDT (UTC-4) on Mar 8
    expect(todayLouisvilleISO(new Date("2026-03-09T03:30:00Z"))).toBe("2026-03-08");
  });

  it("DST end day 2026-11-01: 00:30 and 23:30 local both give Nov 1", () => {
    // 00:30 EDT (UTC-4) on Nov 1
    expect(todayLouisvilleISO(new Date("2026-11-01T04:30:00Z"))).toBe("2026-11-01");
    // 23:30 EST (UTC-5) on Nov 1
    expect(todayLouisvilleISO(new Date("2026-11-02T04:30:00Z"))).toBe("2026-11-01");
  });

  it("defaults to the pinned clock when no instant is passed", () => {
    vi.setSystemTime(new Date("2026-12-02T03:30:00Z"));
    expect(todayLouisvilleISO()).toBe("2026-12-01");
  });
});

describe("isoDateOrToday (alc-u3a)", () => {
  const now = new Date("2026-12-02T03:30:00Z"); // Dec 1 in Louisville

  it("keeps a valid YYYY-MM-DD date unchanged", () => {
    expect(isoDateOrToday("2026-06-03", now)).toBe("2026-06-03");
  });

  it("falls back to today's Louisville date when the value is empty", () => {
    expect(isoDateOrToday("", now)).toBe("2026-12-01");
  });

  it("falls back for malformed text and impossible dates", () => {
    expect(isoDateOrToday("not a date", now)).toBe("2026-12-01");
    expect(isoDateOrToday("2026-02-30", now)).toBe("2026-12-01");
    expect(isoDateOrToday(undefined, now)).toBe("2026-12-01");
  });
});

describe("formatDateOnly (alc-u3a)", () => {
  it("formats 2026-06-03 as 'June 3, 2026' with no timezone shift", () => {
    expect(formatDateOnly("2026-06-03")).toBe("June 3, 2026");
  });

  it("formats the first and last day of a month without shifting", () => {
    expect(formatDateOnly("2026-12-01")).toBe("December 1, 2026");
    expect(formatDateOnly("2026-03-31")).toBe("March 31, 2026");
  });

  it("never returns 'Invalid Date' for a cleared or malformed value", () => {
    vi.setSystemTime(new Date("2026-12-02T03:30:00Z"));
    expect(formatDateOnly("")).not.toMatch(/Invalid/);
    expect(formatDateOnly("garbage")).not.toMatch(/Invalid/);
    expect(formatDateOnly("")).toBe("December 1, 2026");
  });
});

describe("addDays (alc-7h9)", () => {
  it("adds days to a YYYY-MM-DD string across month, year and leap-day boundaries", () => {
    expect(addDays("2026-12-02", 30)).toBe("2027-01-01");
    expect(addDays("2026-01-31", 30)).toBe("2026-03-02");
    expect(addDays("2028-02-01", 30)).toBe("2028-03-02");
  });

  it("returns an empty string for an empty or malformed date", () => {
    expect(addDays("", 30)).toBe("");
    expect(addDays("2026-13-45", 30)).toBe("");
  });
});
