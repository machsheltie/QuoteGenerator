// Quote numbering, draft autosave and history (bead alc-93k). No React.
//
// `storage` is injected (window.localStorage in the app, a fake in tests) and
// may be null, empty or throwing (private windows, blocked storage, quota).
// Every function swallows storage errors and returns a safe value. When a
// write fails the value is kept in memory for the rest of the session, so the
// counter, draft and history still work until the page is closed.
//
// Keys, all under "alc-quote:":
//   counter:<year>  last number issued that year
//   draft           the quote being edited (schema version 1)
//   history         the last HISTORY_LIMIT printed quotes, newest first

const PREFIX = "alc-quote:";
const DRAFT_KEY = `${PREFIX}draft`;
const HISTORY_KEY = `${PREFIX}history`;
const counterKey = (year) => `${PREFIX}counter:${year}`;

export const SCHEMA_VERSION = 1;
export const HISTORY_LIMIT = 50;

// ─── Safe storage access ───

// Values that could not be written, per storage object. A missing storage
// shares one bucket.
const memory = new WeakMap();
const NO_STORAGE = {};
const bucket = (storage) => {
  const key = storage && typeof storage === "object" ? storage : NO_STORAGE;
  let map = memory.get(key);
  if (!map) {
    map = new Map();
    memory.set(key, map);
  }
  return map;
};

const read = (storage, key) => {
  const mem = bucket(storage);
  if (mem.has(key)) return mem.get(key); // newer than anything storage holds
  try {
    const value = storage.getItem(key);
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
};

const write = (storage, key, value) => {
  const mem = bucket(storage);
  try {
    storage.setItem(key, value);
    mem.delete(key);
  } catch {
    mem.set(key, value);
  }
};

const remove = (storage, key) => {
  const mem = bucket(storage);
  try {
    storage.removeItem(key);
    mem.delete(key);
  } catch {
    mem.set(key, null);
  }
};

const readJson = (storage, key) => {
  const raw = read(storage, key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

// ─── Shape checks ───

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const str = (x) => (typeof x === "string" ? x : "");

const normalizeItems = (items) =>
  Array.isArray(items)
    ? items.filter(isObject).map((i) => ({
        description: str(i.description),
        qty: str(i.qty),
        unitPrice: str(i.unitPrice),
      }))
    : [];

// Known fields are coerced to safe types; unknown fields pass through so a
// later field survives a round trip. Returns null for anything unusable.
const normalizeQuote = (raw) => {
  if (!isObject(raw) || raw.v !== SCHEMA_VERSION) return null;
  return {
    ...raw,
    v: SCHEMA_VERSION,
    quoteNumber: str(raw.quoteNumber),
    customerName: str(raw.customerName),
    customerAddress: str(raw.customerAddress),
    quoteDate: str(raw.quoteDate),
    notes: str(raw.notes),
    items: normalizeItems(raw.items),
  };
};

// ─── Draft ───

export const loadDraft = (storage) => normalizeQuote(readJson(storage, DRAFT_KEY));

export const saveDraft = (storage, draft) => {
  write(storage, DRAFT_KEY, JSON.stringify({ ...draft, v: SCHEMA_VERSION }));
};

export const clearDraft = (storage) => {
  remove(storage, DRAFT_KEY);
};

// ─── History ───

export const listHistory = (storage) => {
  const raw = readJson(storage, HISTORY_KEY);
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeQuote).filter(Boolean);
};

// Adds a printed quote at the front. A quote with the same number replaces its
// earlier entry (re-printing a revised quote), and only the newest
// HISTORY_LIMIT are kept.
export const pushHistory = (storage, quote) => {
  const entry = {
    ...quote,
    v: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
  };
  const rest = listHistory(storage).filter((q) => q.quoteNumber !== entry.quoteNumber);
  const next = [entry, ...rest].slice(0, HISTORY_LIMIT);
  write(storage, HISTORY_KEY, JSON.stringify(next));
  return next;
};

// ─── Numbering ───

const formatNumber = (year, seq) => `ALC-${year}-${String(seq).padStart(3, "0")}`;

const sequenceOf = (quoteNumber, year) => {
  const m = /^ALC-(\d{4})-(\d+)$/.exec(quoteNumber);
  return m && Number(m[1]) === year ? Number(m[2]) : 0;
};

// The highest number already issued this year: the larger of the stored
// counter and the newest number in history. A corrupt counter reads as 0, and
// history stops it from ever handing out a number that was already printed.
const lastIssued = (storage, year) => {
  const stored = Number(read(storage, counterKey(year)));
  const counter = Number.isInteger(stored) && stored > 0 ? stored : 0;
  const fromHistory = listHistory(storage).reduce(
    (max, q) => Math.max(max, sequenceOf(q.quoteNumber, year)),
    0
  );
  return Math.max(counter, fromHistory);
};

// The number the next quote would get. Does not use it up, so an abandoned
// draft does not burn a number.
export const peekQuoteNumber = (storage, year) => formatNumber(year, lastIssued(storage, year) + 1);

// Reserves and returns the next number for `year`.
export const nextQuoteNumber = (storage, year) => {
  const seq = lastIssued(storage, year) + 1;
  write(storage, counterKey(year), String(seq));
  return formatNumber(year, seq);
};
