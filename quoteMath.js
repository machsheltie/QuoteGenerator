// Money math for the quote generator. No React in here (bead alc-n2j).
//
// Everything is integer arithmetic:
//   - a unit price is held as integer CENTS,
//   - a quantity is held as integer HUNDREDTHS (2.5 -> 250),
//   - a line amount is round(qty * unitPrice) to the cent, once per line,
//     half away from zero (all values here are non-negative, so half up),
//   - the total is the sum of the line cents.
// The editor total, the preview and the printed PDF all take their lines and
// total from getValidLines() + getTotalCents(), so what is on screen is what
// is printed, and the printed lines always add up to the printed total.
//
// State keeps the raw strings typed into the qty and price fields; they are
// parsed only here, when computing and printing.

// Prices must be below $1,000,000,000.00 (1e11 cents); a line amount too.
export const MAX_PRICE_CENTS = 1e11;
export const MAX_LINE_CENTS = 1e11;
// Quantities must be below 100,000 (1e7 hundredths).
export const MAX_QTY_HUNDREDTHS = 1e7;

const MONEY_RE = /^(\d+|\d{1,3}(?:,\d{3})+)?(?:\.(\d*))?$/;
const QTY_RE = /^(\d*)(?:\.(\d*))?$/;

// Rounds the digit string pair (int, frac) to `places` decimals, half up.
// Works on the digits, so there is no binary float error (1.005 -> 1.01).
const toScaledInt = (intPart, fracPart, places) => {
  const frac = (fracPart || "").padEnd(places + 1, "0");
  let n = Number(intPart || "0") * 10 ** places + Number(frac.slice(0, places) || "0");
  if (Number(frac[places]) >= 5) n += 1;
  return n;
};

/**
 * Parse a typed price into integer cents, or null when it is not a valid price.
 *
 * Accepts (after trimming, with an optional leading "$"):
 *   "0" -> 0, "0.5" -> 50, ".50" -> 50, "75" -> 7500, "1,200.00" -> 120000.
 * More than 2 decimals is rounded to the cent, half away from zero:
 *   "0.125" -> 13, "1.005" -> 101.
 * Returns null for: empty or blank, negative ("-5"), non-numeric ("abc",
 * "NaN", "Infinity"), exponent forms ("1e5"), malformed ("1.2.3", "."),
 * misplaced commas ("1,5"), non-strings, and values of $1,000,000,000.00 or
 * more (after rounding).
 */
export const parseMoneyToCents = (str) => {
  if (typeof str !== "string") return null;
  let s = str.trim();
  if (s.startsWith("$")) s = s.slice(1).trim();
  const m = MONEY_RE.exec(s);
  if (!m) return null;
  const [, intPart, fracPart] = m;
  if (!intPart && !fracPart) return null;
  const cents = toScaledInt((intPart || "").replace(/,/g, ""), fracPart, 2);
  return cents < MAX_PRICE_CENTS ? cents : null;
};

/**
 * Parse a typed quantity into integer hundredths, or null.
 * Accepts non-negative plain numbers with up to 2 decimals, below 100,000:
 * "1" -> 100, "2.5" -> 250, ".25" -> 25, "0" -> 0.
 * Null for blank, negative, non-numeric, exponent, comma or 3+ decimals.
 */
export const parseQtyToHundredths = (str) => {
  if (typeof str !== "string") return null;
  const s = str.trim();
  const m = QTY_RE.exec(s);
  if (!m) return null;
  const [, intPart, fracPart] = m;
  if (!intPart && !fracPart) return null;
  if ((fracPart || "").length > 2) return null;
  const h = toScaledInt(intPart, fracPart, 2);
  return h < MAX_QTY_HUNDREDTHS ? h : null;
};

/** Line amount in cents: qty (hundredths) x unit price (cents), rounded once. */
export const lineCents = (qtyHundredths, unitCents) =>
  Math.floor((qtyHundredths * unitCents + 50) / 100);

/** Integer cents -> "$1,234.56". Never exponent notation; junk -> "$0.00". */
export const formatMoney = (cents) => {
  if (typeof cents !== "number" || !Number.isFinite(cents)) return "$0.00";
  const negative = cents < 0;
  const digits = BigInt(Math.round(Math.abs(cents))).toString().padStart(3, "0");
  const dollars = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${dollars}.${digits.slice(-2)}`;
};

/** Hundredths -> "1", "2.5", "1.25", "0.05". */
export const formatQty = (hundredths) => {
  const whole = Math.floor(hundredths / 100);
  const frac = String(hundredths % 100).padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
};

const describeLine = (item) => {
  const description = String(item?.description ?? "").trim();
  const qtyHundredths = parseQtyToHundredths(String(item?.qty ?? ""));
  const unitCents = parseMoneyToCents(String(item?.unitPrice ?? ""));
  return { description, qtyHundredths, unitCents };
};

/**
 * The lines that are on the quote: a non-empty description, qty > 0, a valid
 * price, and a line amount that fits. Everything that shows or prints a line
 * or the total uses this list.
 */
export const getValidLines = (items) => {
  const lines = [];
  (items || []).forEach((item, index) => {
    const { description, qtyHundredths, unitCents } = describeLine(item);
    if (!description || qtyHundredths === null || unitCents === null) return;
    if (qtyHundredths <= 0) return;
    if (qtyHundredths * unitCents >= MAX_LINE_CENTS * 100) return;
    lines.push({
      index,
      description,
      qty: formatQty(qtyHundredths),
      qtyHundredths,
      unitCents,
      lineCents: lineCents(qtyHundredths, unitCents),
    });
  });
  return lines;
};

/** Total in cents: the sum of the line cents of the given valid lines. */
export const getTotalCents = (lines) => lines.reduce((sum, l) => sum + l.lineCents, 0);

/**
 * Problems with one editor row, as { qty?, price?, warning? } messages.
 * A fully blank row (no description, no price) has no price/warning issue.
 */
export const getRowIssues = (item) => {
  const issues = {};
  const description = String(item?.description ?? "").trim();
  const qtyRaw = String(item?.qty ?? "").trim();
  const priceRaw = String(item?.unitPrice ?? "").trim();

  const qty = parseQtyToHundredths(qtyRaw);
  if (qtyRaw === "") issues.qty = "Enter a quantity.";
  else if (qtyRaw.startsWith("-")) issues.qty = "Quantity can't be negative.";
  else if (qty === null) issues.qty = "Use a number with up to 2 decimals.";
  else if (qty === 0) issues.qty = "Quantity must be more than 0.";

  const unit = parseMoneyToCents(priceRaw);
  if (priceRaw === "") {
    if (description) issues.price = "Enter a price (0 for no charge).";
  } else if (unit === null) {
    issues.price = priceRaw.startsWith("-")
      ? "Price can't be negative."
      : "Enter a price like 12.50, under $1,000,000,000.";
  } else if (qty !== null && qty > 0 && qty * unit >= MAX_LINE_CENTS * 100) {
    issues.price = "This line total is too large.";
  }

  if (!description && priceRaw !== "") {
    issues.warning = "Add a description, or this line is left off the quote.";
  }
  return issues;
};

/** On blur: keep a valid price as typed (trimmed); clear a negative or junk one. */
export const clampMoneyInput = (raw) => {
  const s = String(raw ?? "").trim();
  return parseMoneyToCents(s) === null ? "" : s;
};

/**
 * On blur: keep a valid qty as typed (trimmed); round a non-negative number
 * with extra decimals to 2; clear a negative, junk or oversized one.
 */
export const clampQtyInput = (raw) => {
  const s = String(raw ?? "").trim();
  if (parseQtyToHundredths(s) !== null) return s;
  const m = QTY_RE.exec(s);
  if (!m || (!m[1] && !m[2])) return "";
  const h = toScaledInt(m[1], m[2], 2);
  return h < MAX_QTY_HUNDREDTHS ? formatQty(h) : "";
};
