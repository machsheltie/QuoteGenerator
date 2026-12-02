// Calendar-date helpers for the quote generator (alc-u3a).
//
// A quote's date is a calendar date, not an instant. "Today" is the date in
// America/Louisville, whatever the device or browser timezone is, so a quote
// written at 8 pm on Dec 1 is dated Dec 1. Date-only strings (YYYY-MM-DD) are
// formatted in UTC so that no timezone can shift them to another day.

export const LOUISVILLE_TZ = "America/Louisville";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// True only for a real calendar date written as YYYY-MM-DD.
export const isValidISODate = (value) => {
  if (typeof value !== "string") return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
};

const louisvilleParts = new Intl.DateTimeFormat("en-US", {
  timeZone: LOUISVILLE_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Today's calendar date in Louisville as YYYY-MM-DD. `now` is injectable for tests.
export const todayLouisvilleISO = (now = new Date()) => {
  const parts = Object.fromEntries(louisvilleParts.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

// The value if it is a real YYYY-MM-DD date, otherwise today's Louisville date.
export const isoDateOrToday = (value, now = new Date()) =>
  isValidISODate(value) ? value : todayLouisvilleISO(now);

const longFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
});

// "2026-06-03" -> "June 3, 2026". An empty or malformed value shows today's date.
export const formatDateOnly = (value, now = new Date()) => {
  const [y, mo, d] = isoDateOrToday(value, now).split("-").map(Number);
  // Noon UTC keeps the day stable; the UTC formatter never shifts it.
  return longFormat.format(new Date(Date.UTC(y, mo - 1, d, 12)));
};

// "2026-12-02" + 30 -> "2027-01-01". Works on the calendar date alone (UTC
// arithmetic, no timezone shift). An empty or malformed date gives "".
export const addDays = (value, days) => {
  if (!isValidISODate(value)) return "";
  const [y, mo, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
};
