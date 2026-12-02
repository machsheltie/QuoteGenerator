// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import QuoteGenerator, { buildPrintDocument } from "./quote_generator.jsx";
import { listHistory, pushHistory } from "./quoteStore.js";

// Stacey's Desk answer (q40), copied word for word.
const APPROVED_TERMS = "This quote is valid through the date shown. Prices may change after that date.";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const parse = (html) => new DOMParser().parseFromString(html, "text/html");
const item = { description: "Mow", qty: "1", unitPrice: "10" };
const quote = (over = {}) => ({
  customerName: "Pat",
  customerAddress: "",
  quoteNumber: "ALC-2026-100",
  dateFormatted: "December 2, 2026",
  validThroughFormatted: "January 1, 2027",
  notes: "",
  terms: APPROVED_TERMS,
  ...over,
});

const quoteDateInput = () => document.querySelectorAll('input[type="date"]')[0];
const validThroughInput = () => screen.getByLabelText("Valid through");
const termsInput = () => screen.getByLabelText("Terms");
const nameInput = () => screen.getByPlaceholderText("Customer name");
const descInput = () => screen.getAllByPlaceholderText("Service description")[0];
const priceInput = () => screen.getAllByPlaceholderText("0.00")[0];
const saveButton = () => screen.getByRole("button", { name: "SAVE AS PDF" });
const fillLine = () => {
  fireEvent.change(nameInput(), { target: { value: "Pat" } });
  fireEvent.change(descInput(), { target: { value: "Mow" } });
  fireEvent.change(priceInput(), { target: { value: "45" } });
};

let blobs;
beforeEach(() => {
  blobs = [];
  URL.createObjectURL = vi.fn((blob) => {
    blobs.push(blob);
    return "blob:test";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(window, "open").mockReturnValue({ addEventListener: vi.fn() });
});

describe("valid-through date on the printed quote (alc-7h9)", () => {
  it("prints the formatted valid-through date", () => {
    const text = parse(buildPrintDocument(quote(), [item])).body.textContent;
    expect(text).toContain("Valid through January 1, 2027");
  });

  it("omits the line when there is no valid-through date, with no 'Invalid Date'", () => {
    const text = parse(buildPrintDocument(quote({ validThroughFormatted: "" }), [item])).body.textContent;
    expect(text).not.toContain("Valid through");
    expect(text).not.toContain("Invalid");
  });
});

describe("terms line on the printed quote (alc-7h9)", () => {
  it("prints the approved terms text verbatim", () => {
    const text = parse(buildPrintDocument(quote(), [item])).body.textContent;
    expect(text).toContain(APPROVED_TERMS);
  });

  it("escapes the terms like all other typed text", () => {
    const hostile = "</div><img src=x onerror=alert(1)><script>alert(2)</script>";
    const doc = parse(buildPrintDocument(quote({ terms: hostile }), [item]));
    expect(doc.querySelector("img[onerror]")).toBeNull();
    expect(doc.querySelectorAll("script").length).toBe(1);
    expect(doc.body.textContent).toContain(hostile);
  });

  it("omits the terms block when the terms are cleared", () => {
    const text = parse(buildPrintDocument(quote({ terms: "" }), [item])).body.textContent;
    expect(text).not.toContain("TERMS");
  });
});

describe("valid-through input (alc-7h9)", () => {
  it("defaults to the quote date plus 30 days and follows the quote date until edited", () => {
    render(<QuoteGenerator />);
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-02" } });
    expect(validThroughInput().value).toBe("2027-01-01");
    fireEvent.change(quoteDateInput(), { target: { value: "2026-03-01" } });
    expect(validThroughInput().value).toBe("2026-03-31");
  });

  it("keeps a hand-edited date when the quote date changes", () => {
    render(<QuoteGenerator />);
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-02" } });
    fireEvent.change(validThroughInput(), { target: { value: "2026-12-20" } });
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-05" } });
    expect(validThroughInput().value).toBe("2026-12-20");
  });

  it("a cleared date stays cleared and prints no valid-through line", async () => {
    render(<QuoteGenerator />);
    fillLine();
    fireEvent.change(validThroughInput(), { target: { value: "" } });
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-05" } });
    expect(validThroughInput().value).toBe("");
    expect(document.body.textContent).not.toContain("Invalid");
    fireEvent.click(saveButton());
    const html = await blobs[0].text();
    expect(html).not.toContain("Valid through");
    expect(html).not.toContain("Invalid");
  });

  it("the terms textarea starts with the approved text and it prints from the real button", async () => {
    render(<QuoteGenerator />);
    expect(termsInput().value).toBe(APPROVED_TERMS);
    fillLine();
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-02" } });
    fireEvent.click(saveButton());
    const text = parse(await blobs[0].text()).body.textContent;
    expect(text).toContain(APPROVED_TERMS);
    expect(text).toContain("Valid through January 1, 2027");
  });
});

describe("persistence (alc-7h9)", () => {
  it("restores an edited valid-through date and edited terms after a remount", () => {
    const first = render(<QuoteGenerator />);
    fillLine();
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-02" } });
    fireEvent.change(validThroughInput(), { target: { value: "2026-12-20" } });
    fireEvent.change(termsInput(), { target: { value: "Custom terms" } });
    first.unmount();

    render(<QuoteGenerator />);
    expect(validThroughInput().value).toBe("2026-12-20");
    expect(termsInput().value).toBe("Custom terms");
    // still counts as hand-edited: changing the quote date must not move it
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-05" } });
    expect(validThroughInput().value).toBe("2026-12-20");
  });

  it("restores a cleared valid-through date as cleared", () => {
    const first = render(<QuoteGenerator />);
    fillLine();
    fireEvent.change(validThroughInput(), { target: { value: "" } });
    first.unmount();
    render(<QuoteGenerator />);
    expect(validThroughInput().value).toBe("");
  });

  it("reopening from history restores both fields", () => {
    const first = render(<QuoteGenerator />);
    fillLine();
    fireEvent.change(quoteDateInput(), { target: { value: "2026-12-02" } });
    fireEvent.change(validThroughInput(), { target: { value: "2026-12-20" } });
    fireEvent.change(termsInput(), { target: { value: "Custom terms" } });
    fireEvent.click(saveButton());
    const saved = listHistory(window.localStorage)[0];
    expect(saved.validThrough).toBe("2026-12-20");
    expect(saved.terms).toBe("Custom terms");
    const number = saved.quoteNumber;
    first.unmount();

    window.localStorage.removeItem("alc-quote:draft");
    render(<QuoteGenerator />);
    fireEvent.click(screen.getByRole("button", { name: `Open quote ${number}` }));
    expect(validThroughInput().value).toBe("2026-12-20");
    expect(termsInput().value).toBe("Custom terms");
  });

  it("an older saved quote without the new fields opens with the approved terms and a 30-day default", () => {
    pushHistory(window.localStorage, {
      quoteNumber: "ALC-2026-001",
      customerName: "Old",
      customerAddress: "",
      quoteDate: "2026-12-02",
      notes: "",
      items: [item],
      numberReserved: true,
    });
    render(<QuoteGenerator />);
    fireEvent.click(screen.getByRole("button", { name: "Open quote ALC-2026-001" }));
    expect(validThroughInput().value).toBe("2027-01-01");
    expect(termsInput().value).toBe(APPROVED_TERMS);
  });
});
