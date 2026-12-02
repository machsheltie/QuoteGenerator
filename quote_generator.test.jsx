// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QuoteGenerator from "./quote_generator.jsx";

afterEach(cleanup);

const priceInput = (row = 0) => screen.getAllByPlaceholderText("0.00")[row];
const descInput = (row = 0) => screen.getAllByPlaceholderText("Service description")[row];
const qtyInput = (row = 0) => screen.getAllByLabelText(/^Quantity, line/)[row];
const saveButton = () => screen.getByRole("button", { name: "SAVE AS PDF" });
const editorTotal = () => screen.getByTestId("editor-total").textContent;

describe("unit price field (I4)", () => {
  it("typing '0.75' leaves the field showing '0.75'", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.type(priceInput(), "0.75");
    expect(priceInput().value).toBe("0.75");
  });

  it("typing '0' shows '0'", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.type(priceInput(), "0");
    expect(priceInput().value).toBe("0");
  });

  it("typing '-5' is cleared on blur and never counted as a negative amount", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.type(descInput(), "Mowing");
    await user.type(priceInput(), "-5");
    expect(screen.getByText("Price can't be negative.")).toBeTruthy();
    expect(editorTotal()).toBe("$0.00");
    await user.tab();
    expect(priceInput().value).toBe("");
    expect(editorTotal()).toBe("$0.00");
  });

  it("a negative qty is cleared on blur", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.clear(qtyInput());
    await user.type(qtyInput(), "-3");
    await user.tab();
    expect(qtyInput().value).toBe("");
  });
});

describe("blank qty (I3)", () => {
  it("shows an inline error and is not silently counted as 0 or 1 in the total", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.type(descInput(), "Mowing");
    await user.type(priceInput(), "50");
    expect(editorTotal()).toBe("$50.00");
    await user.clear(qtyInput());
    expect(screen.getByText("Enter a quantity.")).toBeTruthy();
    expect(editorTotal()).toBe("$0.00");
    expect(saveButton().disabled).toBe(true);
  });
});

describe("Save as PDF control and row warnings (I2)", () => {
  it("is disabled with a visible reason when there are no valid lines, enabled with one", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    expect(saveButton().disabled).toBe(true);
    expect(screen.getByTestId("print-blocked-reason").textContent).toMatch(/at least one line/i);

    await user.type(descInput(), "Mowing");
    expect(saveButton().disabled).toBe(true); // description alone, no price
    await user.type(priceInput(), "40");
    expect(saveButton().disabled).toBe(false);
    expect(screen.queryByTestId("print-blocked-reason")).toBeNull();
  });

  it("a row with a price but no description shows an inline warning", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.type(priceInput(), "450");
    expect(screen.getByText(/Add a description, or this line is left off the quote/)).toBeTruthy();
    expect(editorTotal()).toBe("$0.00");
    expect(saveButton().disabled).toBe(true);
  });
});

describe("one source for the total (I2)", () => {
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

  const readBlob = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsText(blob);
    });

  it("editor, preview, print block and the printed page agree and leave out the undescribed row", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    // Row 1: price, no description (must be left out everywhere).
    await user.type(priceInput(0), "450");
    await user.click(screen.getByRole("button", { name: "+ ADD ITEM" }));
    await user.type(descInput(1), "Mowing");
    await user.type(priceInput(1), "40");
    await user.click(screen.getByRole("button", { name: "+ ADD ITEM" }));
    await user.type(descInput(2), "Edging");
    await user.clear(qtyInput(2));
    await user.type(qtyInput(2), "2.5");
    await user.type(priceInput(2), "0.125");

    // 40.00 + round(2.5 x 0.13) = 0.33 -> 40.33
    expect(editorTotal()).toBe("$40.33");

    await user.click(screen.getByRole("button", { name: "PREVIEW" }));
    const preview = screen.getByTestId("quote-preview");
    expect(within(preview).getByTestId("quote-total").textContent).toBe("$40.33");
    expect(within(preview).queryByText("$450.00")).toBeNull();
    expect(within(screen.getByTestId("print-only")).getByTestId("quote-total").textContent).toBe("$40.33");

    await user.click(saveButton());
    expect(blobs).toHaveLength(1);
    const html = await readBlob(blobs[0]);
    expect(html).toMatch(/TOTAL<\/span>\s*<span[^>]*>\$40\.33<\/span>/);
    expect(html).not.toContain("450");
    expect(html).toContain("Mowing");
    expect(html).toContain("Edging");
  });

  it("does not open a print page when there are no valid lines", async () => {
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await user.click(saveButton());
    expect(window.open).not.toHaveBeenCalled();
    expect(blobs).toHaveLength(0);
  });
});

describe("quote date (alc-u3a)", () => {
  const dateInput = () => document.querySelector('input[type="date"]');

  it("a cleared date falls back to today's Louisville date and never shows 'Invalid'", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-02T03:30:00Z")); // 10:30 pm EST on Dec 1
      const user = userEvent.setup();
      render(<QuoteGenerator />);
      expect(dateInput().value).toBe("2026-12-01");
      await user.clear(dateInput());
      await user.tab();
      expect(dateInput().value).toBe("2026-12-01");
      expect(document.body.textContent).toContain("December 1, 2026");
      expect(document.body.textContent).not.toContain("Invalid");
    } finally {
      vi.useRealTimers();
    }
  });
});
