// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import QuoteGenerator, { ScaledPreview } from "./quote_generator.jsx";

afterEach(cleanup);

const saveButton = () => screen.getByRole("button", { name: "SAVE AS PDF" });

describe("Save as PDF when the browser blocks the popup (alc-h15)", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(window, "print").mockImplementation(() => {});
  });

  const fillQuote = async (user) => {
    await user.type(screen.getByPlaceholderText("Service description"), "Mowing");
    await user.type(screen.getByPlaceholderText("0.00"), "40");
  };

  it("window.open returning null shows an alert message and prints the page once", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await fillQuote(user);
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(saveButton());
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/blocked/i);
    expect(alert.textContent).toMatch(/print/i);
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it("window.open returning a window shows no message and does not print this page", async () => {
    vi.spyOn(window, "open").mockReturnValue({ addEventListener: vi.fn() });
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await fillQuote(user);
    await user.click(saveButton());
    expect(window.open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(window.print).not.toHaveBeenCalled();
  });

  it("the message goes away after a later save that works", async () => {
    vi.spyOn(window, "open").mockReturnValueOnce(null).mockReturnValue({ addEventListener: vi.fn() });
    const user = userEvent.setup();
    render(<QuoteGenerator />);
    await fillQuote(user);
    await user.click(saveButton());
    expect(screen.getByRole("alert")).toBeTruthy();
    await user.click(saveButton());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("ScaledPreview fits its container (alc-h15)", () => {
  let callbacks;
  class FakeRO {
    constructor(cb) {
      callbacks.push(cb);
    }
    observe() {}
    disconnect() {}
  }
  const resize = (width) =>
    act(() => {
      callbacks.forEach((cb) => cb([{ contentRect: { width } }]));
    });
  beforeEach(() => {
    callbacks = [];
    // The quote page is 1000px tall at natural size in this test.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(1000);
  });

  const setup = () =>
    render(
      <ScaledPreview naturalWidth={816} ResizeObserverImpl={FakeRO}>
        <div>content</div>
      </ScaledPreview>
    );

  it("scales down to the container width and shrinks the wrapper height with it", () => {
    setup();
    resize(408);
    const inner = screen.getByTestId("preview-scaled");
    expect(inner.style.transform).toBe("scale(0.5)");
    expect(screen.getByTestId("preview-fit").style.height).toBe("500px");
  });

  it("never scales above 1 on a wide container", () => {
    setup();
    resize(1200);
    expect(screen.getByTestId("preview-scaled").style.transform).toBe("scale(1)");
    expect(screen.getByTestId("preview-fit").style.height).toBe("1000px");
  });

  it("does not use the non-standard zoom property", () => {
    setup();
    resize(300);
    expect(screen.getByTestId("preview-scaled").style.zoom).toBeFalsy();
  });
});
