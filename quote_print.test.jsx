// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { buildPrintDocument, escapeHtml } from "./quote_generator.jsx";

const parse = (html) => new DOMParser().parseFromString(html, "text/html");
const item = (description, qty = "1", unitPrice = "10") => ({ description, qty, unitPrice });
const quote = (over = {}) => ({
  customerName: "Pat",
  customerAddress: "",
  quoteNumber: "ALC-2026-100",
  dateFormatted: "December 2, 2026",
  notes: "",
  ...over,
});

describe("buildPrintDocument escapes typed text (alc-hxf)", () => {
  it("hostile text in every field yields no extra script, no onerror, and the typed text verbatim", () => {
    const q = quote({
      customerName: '"><b>x</b>',
      customerAddress: "a & b",
      quoteNumber: "</title><script>alert(5)</script>",
      notes: "</div><img src=x onerror=alert(1)>",
    });
    const desc = "<script>alert(1)</script>";
    const doc = parse(buildPrintDocument(q, [item(desc)]));

    const scripts = doc.querySelectorAll("script");
    expect(scripts.length).toBe(1);
    expect(scripts[0].textContent).toBe("window.onload = function() { window.print(); }");
    expect(doc.querySelector("img[onerror]")).toBeNull();
    expect(doc.querySelectorAll("img").length).toBe(1); // the logo only
    expect(doc.querySelector("b")).toBeNull();

    const text = doc.body.textContent;
    expect(text).toContain(desc);
    expect(text).toContain(q.notes);
    expect(text).toContain(q.customerName);
    expect(text).toContain(q.customerAddress);
    expect(text).toContain(q.quoteNumber);
    expect(doc.querySelector("tbody td").textContent).toBe(desc);
  });

  it("keeps 'Trim hedges <6 ft & clean' as that exact text in the table cell", () => {
    const doc = parse(buildPrintDocument(quote(), [item("Trim hedges <6 ft & clean")]));
    expect(doc.querySelector("tbody td").textContent).toBe("Trim hedges <6 ft & clean");
  });

  it("escapes the quote number in <title>", () => {
    const doc = parse(
      buildPrintDocument(quote({ quoteNumber: "</title><script>" }), [item("Mow")])
    );
    expect(doc.title).toBe("Quote - </title><script>");
    expect(doc.querySelectorAll("script").length).toBe(1);
  });

  it("keeps the print CSS and the visible wording", () => {
    const html = buildPrintDocument(quote({ notes: "Be nice" }), [item("Mow", "2", "5")]);
    expect(html).toContain("@page { margin: 0.5in; size: letter; }");
    expect(html).toContain("print-color-adjust: exact");
    const text = parse(html).body.textContent;
    for (const s of ["PREPARED FOR", "DESCRIPTION", "TOTAL", "$10.00", "NOTES", "Thank you for choosing Aaron's Lawn Care!"])
      expect(text).toContain(s);
  });
});

describe("escapeHtml", () => {
  it("escapes & < > \" '", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
