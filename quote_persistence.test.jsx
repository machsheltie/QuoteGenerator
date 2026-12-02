// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QuoteGenerator from "./quote_generator.jsx";
import { pushHistory, listHistory } from "./quoteStore.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const YEAR = new Date().getFullYear();
const num = (n) => `ALC-${YEAR}-${String(n).padStart(3, "0")}`;

const nameInput = () => screen.getByPlaceholderText("Customer name");
const addressInput = () => screen.getByPlaceholderText("Street address, city");
const descInput = (row = 0) => screen.getAllByPlaceholderText("Service description")[row];
const priceInput = (row = 0) => screen.getAllByPlaceholderText("0.00")[row];
const qtyInput = (row = 0) => screen.getAllByLabelText(/^Quantity, line/)[row];
const notesInput = () => screen.getByPlaceholderText(/Additional notes/);
const numberInput = () => screen.getByDisplayValue(/^ALC-\d{4}-\d+$/);
const newButton = () => screen.getByRole("button", { name: "+ NEW QUOTE" });
const saveButton = () => screen.getByRole("button", { name: "SAVE AS PDF" });
const historyItems = () => screen.queryAllByTestId("history-item");

const fill = (name, desc, price) => {
  fireEvent.change(nameInput(), { target: { value: name } });
  fireEvent.change(descInput(0), { target: { value: desc } });
  fireEvent.change(priceInput(0), { target: { value: price } });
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

describe("draft autosave (I6)", () => {
  it("restores the customer name and a line after unmount and remount", async () => {
    const user = userEvent.setup();
    const first = render(<QuoteGenerator />);
    await user.type(nameInput(), "Pat Jones");
    await user.type(addressInput(), "12 Elm St");
    await user.type(descInput(), "Mow front yard");
    await user.type(priceInput(), "45");
    first.unmount();

    render(<QuoteGenerator />);
    expect(nameInput().value).toBe("Pat Jones");
    expect(addressInput().value).toBe("12 Elm St");
    expect(descInput().value).toBe("Mow front yard");
    expect(priceInput().value).toBe("45");
    expect(screen.getByTestId("editor-total").textContent).toBe("$45.00");
  });

  it("restores every line, the notes and the quantity", () => {
    const first = render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.change(qtyInput(0), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "+ ADD ITEM" }));
    fireEvent.change(descInput(1), { target: { value: "Edging" } });
    fireEvent.change(priceInput(1), { target: { value: "15" } });
    fireEvent.change(notesInput(), { target: { value: "Gate code 1234" } });
    first.unmount();

    render(<QuoteGenerator />);
    expect(descInput(0).value).toBe("Mowing");
    expect(qtyInput(0).value).toBe("3");
    expect(descInput(1).value).toBe("Edging");
    expect(priceInput(1).value).toBe("15");
    expect(notesInput().value).toBe("Gate code 1234");
    expect(screen.getByTestId("editor-total").textContent).toBe("$135.00");
  });

  it("saves about 300 ms after the last change, not on every keystroke", () => {
    vi.useFakeTimers();
    render(<QuoteGenerator />);
    fireEvent.change(nameInput(), { target: { value: "Pat" } });
    act(() => void vi.advanceTimersByTime(299));
    expect(localStorage.getItem("alc-quote:draft")).toBeNull();
    act(() => void vi.advanceTimersByTime(2));
    expect(JSON.parse(localStorage.getItem("alc-quote:draft")).customerName).toBe("Pat");
    expect(JSON.parse(localStorage.getItem("alc-quote:draft")).v).toBe(1);
  });

  it("saves a pending change when the page is hidden, before the debounce fires", () => {
    vi.useFakeTimers();
    render(<QuoteGenerator />);
    fireEvent.change(nameInput(), { target: { value: "Pat" } });
    expect(localStorage.getItem("alc-quote:draft")).toBeNull();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(JSON.parse(localStorage.getItem("alc-quote:draft")).customerName).toBe("Pat");
  });

  it("does not store an empty draft or use up a number just by opening the page", () => {
    for (let i = 0; i < 3; i++) render(<QuoteGenerator />).unmount();
    expect(localStorage.getItem("alc-quote:draft")).toBeNull();
    render(<QuoteGenerator />);
    expect(numberInput().value).toBe(num(1));
  });

  it("ignores a corrupt draft and starts blank", () => {
    localStorage.setItem("alc-quote:draft", "{oops");
    render(<QuoteGenerator />);
    expect(nameInput().value).toBe("");
    expect(descInput().value).toBe("");
  });

  it("still works when storage throws on every call", async () => {
    const user = userEvent.setup();
    const storage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const first = render(<QuoteGenerator storage={storage} />);
    await user.type(nameInput(), "Pat");
    await user.type(descInput(), "Mowing");
    await user.type(priceInput(), "40");
    await user.click(saveButton());
    expect(blobs).toHaveLength(1);
    expect(numberInput().value).toBe(num(1));
    expect(() => first.unmount()).not.toThrow();
  });
});

describe("NEW QUOTE (I6)", () => {
  it("asks first when the draft has content: cancel keeps every field", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.change(addressInput(), { target: { value: "12 Elm St" } });
    fireEvent.click(newButton());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(nameInput().value).toBe("Pat");
    expect(addressInput().value).toBe("12 Elm St");
    expect(descInput().value).toBe("Mowing");
    expect(priceInput().value).toBe("40");
  });

  it("clears every field and the saved draft when confirmed", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const first = render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.change(addressInput(), { target: { value: "12 Elm St" } });
    fireEvent.click(newButton());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(nameInput().value).toBe("");
    expect(addressInput().value).toBe("");
    expect(descInput().value).toBe("");
    expect(priceInput().value).toBe("");
    expect(localStorage.getItem("alc-quote:draft")).toBeNull();
    first.unmount();
    render(<QuoteGenerator />);
    expect(nameInput().value).toBe("");
    expect(descInput().value).toBe("");
  });

  it("does not ask when the draft is empty", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fireEvent.click(newButton());
    expect(confirm).not.toHaveBeenCalled();
  });

  it("does not ask after only the date or the quote number was touched", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fireEvent.change(numberInput(), { target: { value: "ALC-2026-099" } });
    fireEvent.click(newButton());
    expect(confirm).not.toHaveBeenCalled();
  });

  it("a note typed over the default counts as content", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<QuoteGenerator />);
    fireEvent.change(notesInput(), { target: { value: "Call before arriving" } });
    fireEvent.click(newButton());
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe("quote numbers (I5)", () => {
  it("the number after a remount equals the one before", () => {
    const first = render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    const before = numberInput().value;
    expect(before).toBe(num(1));
    first.unmount();
    render(<QuoteGenerator />);
    expect(numberInput().value).toBe(before);
  });

  it("is the same after remount even once another number has been issued elsewhere", () => {
    const first = render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    first.unmount();
    // Another tab prints quote 001 while this draft sits unprinted.
    pushHistory(localStorage, { quoteNumber: num(1), customerName: "Other", items: [] });
    render(<QuoteGenerator />);
    expect(numberInput().value).toBe(num(1)); // shown unchanged until printed
    fireEvent.click(saveButton());
    expect(numberInput().value).toBe(num(2)); // but never reissued
    expect(listHistory(localStorage).map((q) => q.quoteNumber)).toEqual([num(2), num(1)]);
  });

  it("printing reserves the number; the next quote gets the next one", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.click(saveButton());
    expect(numberInput().value).toBe(num(1));
    fireEvent.click(newButton());
    expect(numberInput().value).toBe(num(2));
  });

  it("an abandoned draft does not burn a number", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.click(newButton());
    expect(numberInput().value).toBe(num(1));
  });

  it("printing the same quote again keeps its number and one history entry", () => {
    render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.click(saveButton());
    fireEvent.change(priceInput(0), { target: { value: "45" } });
    fireEvent.click(saveButton());
    expect(numberInput().value).toBe(num(1));
    expect(historyItems()).toHaveLength(1);
    expect(blobs).toHaveLength(2);
  });

  it("the printed page carries the reserved number", async () => {
    render(<QuoteGenerator />);
    fill("Pat", "Mowing", "40");
    fireEvent.click(saveButton());
    const html = await blobs[0].text();
    expect(html).toContain(`<title>Quote - ${num(1)}</title>`);
  });
});

describe("history (I6)", () => {
  it("printing adds the quote to the history list", () => {
    render(<QuoteGenerator />);
    expect(historyItems()).toHaveLength(0);
    fill("Pat Jones", "Mowing", "40");
    fireEvent.click(saveButton());
    const items = historyItems();
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(num(1))).toBeTruthy();
    expect(within(items[0]).getByText(/Pat Jones/)).toBeTruthy();
    expect(within(items[0]).getByText(/\$40\.00/)).toBeTruthy();
  });

  it("does not add anything when printing is blocked", () => {
    render(<QuoteGenerator />);
    fireEvent.click(saveButton());
    expect(historyItems()).toHaveLength(0);
    expect(listHistory(localStorage)).toEqual([]);
  });

  it("reopening a quote restores all its fields and its original number", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fill("Pat Jones", "Mowing", "40");
    fireEvent.change(addressInput(), { target: { value: "12 Elm St" } });
    fireEvent.change(qtyInput(0), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "+ ADD ITEM" }));
    fireEvent.change(descInput(1), { target: { value: "Edging" } });
    fireEvent.change(priceInput(1), { target: { value: "15.50" } });
    fireEvent.change(notesInput(), { target: { value: "Gate code 1234" } });
    fireEvent.click(saveButton());
    const printedNumber = numberInput().value;

    fireEvent.click(newButton());
    expect(nameInput().value).toBe("");
    expect(numberInput().value).not.toBe(printedNumber);

    fireEvent.click(screen.getByRole("button", { name: `Open quote ${printedNumber}` }));
    expect(nameInput().value).toBe("Pat Jones");
    expect(addressInput().value).toBe("12 Elm St");
    expect(descInput(0).value).toBe("Mowing");
    expect(qtyInput(0).value).toBe("2");
    expect(priceInput(0).value).toBe("40");
    expect(descInput(1).value).toBe("Edging");
    expect(priceInput(1).value).toBe("15.50");
    expect(notesInput().value).toBe("Gate code 1234");
    expect(numberInput().value).toBe(printedNumber);
    expect(screen.getByTestId("editor-total").textContent).toBe("$95.50");
  });

  it("a reopened quote is also what survives a remount", () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const first = render(<QuoteGenerator />);
    fill("Pat Jones", "Mowing", "40");
    fireEvent.click(saveButton());
    fireEvent.click(newButton());
    fireEvent.click(screen.getByRole("button", { name: `Open quote ${num(1)}` }));
    first.unmount();
    render(<QuoteGenerator />);
    expect(nameInput().value).toBe("Pat Jones");
    expect(numberInput().value).toBe(num(1));
  });

  it("asks before replacing unsaved work with a reopened quote; cancel keeps the work", () => {
    const confirm = vi.spyOn(window, "confirm");
    confirm.mockReturnValue(true);
    render(<QuoteGenerator />);
    fill("Pat Jones", "Mowing", "40");
    fireEvent.click(saveButton());
    fireEvent.click(newButton());
    fill("Someone Else", "Trimming", "20");

    confirm.mockClear();
    confirm.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: `Open quote ${num(1)}` }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(nameInput().value).toBe("Someone Else");
  });

  it("does not ask when the current quote is already saved unchanged in history", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    fill("Pat Jones", "Mowing", "40");
    fireEvent.click(saveButton());
    confirm.mockClear();
    fireEvent.click(screen.getByRole("button", { name: `Open quote ${num(1)}` }));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps only the last 50 of 55 printed quotes", { timeout: 60000 }, () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<QuoteGenerator />);
    for (let i = 1; i <= 55; i++) {
      fill(`Customer ${i}`, "Mowing", "40");
      fireEvent.click(saveButton());
      fireEvent.click(newButton());
    }
    const items = historyItems();
    expect(items).toHaveLength(50);
    expect(within(items[0]).getByText(num(55))).toBeTruthy();
    expect(within(items[49]).getByText(num(6))).toBeTruthy();
    expect(listHistory(localStorage)).toHaveLength(50);
  });

  it("shows history saved in an earlier visit", () => {
    pushHistory(localStorage, {
      quoteNumber: num(4),
      customerName: "Old Customer",
      items: [{ description: "Mulch", qty: "1", unitPrice: "80" }],
      totalCents: 8000,
    });
    render(<QuoteGenerator />);
    expect(historyItems()).toHaveLength(1);
    expect(numberInput().value).toBe(num(5));
  });
});
