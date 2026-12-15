// Values of a test line read by the local AI: keep only the ones written in the
// request. A small model sometimes fills in a duration nobody gave, and the chamber
// hours (and so the price) are worked out from these values.

const WORDS = { half: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const UNIT_MINUTES = [
  [/^(d|day|days)$/, 1440],
  [/^(h|hr|hrs|hour|hours)$/, 60],
  [/^(min|mins|minute|minutes)$/, 1],
  [/^(s|sec|secs|second|seconds)$/, 1 / 60],
];
const TIME_UNIT = "(?:days?|d|hours?|hrs?|h|minutes?|mins?|min|seconds?|secs?|s)";
const minutesOf = (n, unit) => Number(n) * (UNIT_MINUTES.find(([re]) => re.test(unit))?.[1] ?? NaN);
const TIME = /(_min|_sec)$|^minutes_/; // parameters that are a time
const close = (a, b) => Math.abs(a - b) <= 0.011 * Math.max(1, Math.abs(b));

// Other characters people type for the degree sign ("+50⁰C" is a superscript zero)
const DEGREE_SIGNS = /[\u2070\u00ba\u02da\u1d52\u2218\u25e6]/g;

const normalise = (text) => {
  let s = String(text || "").replace(DEGREE_SIGNS, "°").toLowerCase();
  for (const [word, n] of Object.entries(WORDS)) s = s.replace(new RegExp(`\\b${word}\\b`, "g"), String(n));
  return s
    .replace(/\b(\d{1,2}):([0-5]\d)\s*(h|hrs?|hours?)\b/g, (_, h, m, unit) => `${Number(h) + Number(m) / 60} ${unit}`) // "1:30 hours"
    .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{4}\b/g, " ") // dates and times of day are not test values
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b\d{1,2}:\d{2}\b/g, " ");
};

// A count needs its word in the request: "cycles", "axis" or the direction, "shocks"
const WORD_FOR = [
  [/^cycles$/, /cycle/],
  [/^axes$/, /\bax[ie]s\b|\bx\b|direction|vertical|lateral/],
  [/^pulses/, /shock|bump|pulse/],
];
const sensible = (values, text) => {
  const s = normalise(text);
  return Object.fromEntries(Object.entries(values).filter(([k]) => WORD_FOR.every(([key, word]) => !key.test(k) || word.test(s))));
};

// Every time written with its unit, in minutes ("3 us" and "1 ms" are not test times)
const timesIn = (s) => {
  const out = [];
  for (const [, n, unit] of s.matchAll(/(\d+(?:\.\d+)?)\s*-?\s*([a-zµμ]+)/g)) {
    const u = UNIT_MINUTES.find(([re]) => re.test(unit));
    if (u) out.push(Number(n) * u[1]);
  }
  return out;
};

// Temperatures ("71 C", "-20 to +60°C") and ramp rates ("5 °C/min"), so a voltage is
// never taken for one
const DEGREE = "\\s*(?:°|º|℃|deg(?:ree)?s?\\b)?\\s*(?:c\\b|celsius|℃)?";
const temperaturesIn = (s) => {
  const out = [];
  const one = /(\d+(?:\.\d+)?)\s*(?:±\s*\d+(?:\.\d+)?\s*)?(?:(?:°|º|deg(?:ree)?s?\.?)\s*c?\b|℃|°|º|c\b|celsius)/g;
  for (const [, n] of s.matchAll(one)) out.push(Number(n));
  const range = new RegExp(`(\\d+(?:\\.\\d+)?)${DEGREE}\\s*(?:to|and|/|~|–|-)\\s*[-+−]?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:°|º|℃|deg|c\\b)`, "g");
  for (const [, a, b] of s.matchAll(range)) out.push(Number(a), Number(b));
  return out;
};
const ratesIn = (s) => [...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:°|º|℃|deg)?\s*[ck]?\s*(?:\/|per)\s*min/g)].map((m) => Number(m[1]));

// Ramp rates written in the request, in °C/min ("5 Deg C/min or 10 Deg C/min" = 5 and 10)
const rampRatesIn = (text) => ratesIn(normalise(text));

// Shocks / bumps per minute, when the customer gives a rate ("2 to 3 bumps per second",
// "60 shocks/min"). The slowest one, so the hours are never too low.
const pulseRateIn = (text) => {
  const m = normalise(text).match(
    /(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(?:bumps?|shocks?|pulses?)\s*(?:per|\/)\s*(s|sec|second|m|min|minute)\b/,
  );
  if (!m) return null;
  const slowest = Math.min(Number(m[1]), Number(m[2] ?? m[1]));
  return slowest > 0 ? slowest * (m[3].startsWith("s") ? 60 : 1) : null;
};

/**
 * @param {object} values {name: number} as read by the AI
 * @param {string} text the test's name, procedure and conditions as the customer wrote them
 * @returns {{values: object, removed: string[]}}
 */
const keepWrittenValues = (values, text) => {
  const s = normalise(text);
  const numbers = (s.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  const times = timesIn(s);
  const temperatures = temperaturesIn(s);
  const rates = ratesIn(s);
  const kept = {};
  const removed = [];
  for (const [name, value] of Object.entries(values)) {
    const v = Math.abs(Number(value));
    let written;
    if (/_sec$/.test(name)) written = times.some((t) => close(t * 60, v));
    else if (TIME.test(name)) written = times.some((t) => close(t, v));
    else if (/temp$/.test(name)) written = temperatures.some((n) => close(n, v));
    else if (/ramp_(up_|down_)?rate$/.test(name)) written = rates.some((n) => close(n, v));
    else written = numbers.some((n) => close(n, v)) || (name === "axes" && v === 3 && /\bx\b.{0,6}\by\b.{0,8}\bz\b/.test(s));
    if (written && Object.keys(sensible({ [name]: value }, text)).length) kept[name] = value;
    else if (v) removed.push(name); // a 0 only means "not given"
  }
  return { values: kept, removed };
};

module.exports = { normalise, sensible, TIME_UNIT, minutesOf, keepWrittenValues, pulseRateIn, rampRatesIn };
