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
const TIME = /(_min|_sec)$|^minutes_/; // parameters that are a time
const close = (a, b) => Math.abs(a - b) <= 0.011 * Math.max(1, Math.abs(b));

const normalise = (text) => {
  let s = String(text || "").toLowerCase();
  for (const [word, n] of Object.entries(WORDS)) s = s.replace(new RegExp(`\\b${word}\\b`, "g"), String(n));
  return s;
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
    if (written) kept[name] = value;
    else removed.push(name);
  }
  return { values: kept, removed };
};

module.exports = { keepWrittenValues };
