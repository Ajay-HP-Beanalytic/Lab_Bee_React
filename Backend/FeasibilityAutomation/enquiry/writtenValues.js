// The test values a customer wrote, read by rules from the wording of one test
// ("-40 to +70 °C, 10 cycles, 10 °C/min, dwell 10 min", "10 min/axis", "4000 bumps").
//
// A small AI model puts such values under the wrong name (4000 bumps as "cycles") or
// fills in zeros, so clearly written values are read here and win over the AI's. Only
// what is clear is taken: with two different durations or three temperatures nothing is
// returned for that value, and the AI's answer (or a person) decides.

const { normalise, sensible, TIME_UNIT, minutesOf } = require("./valuesCheck");

const PULSE_TYPES = ["SHOCK", "BUMP"];
const N = "(\\d+(?:\\.\\d+)?)";
const T = `${N}\\s*-?\\s*(${TIME_UNIT})\\b`; // two groups: number, unit
const only = (list) => {
  const different = [...new Set(list.map((v) => Math.round(v * 1000) / 1000))];
  return different.length === 1 ? different[0] : null;
};
const all = (s, pattern, value) => [...s.matchAll(new RegExp(pattern, "g"))].map(value);
const times = (s, pattern) => all(s, pattern, (m) => minutesOf(m[1], m[2]));

// Tolerances ("-57 ± 2 °C", "4000 ± 10") and corrections say nothing about the value itself
const clean = (text) =>
  normalise(text)
    .replace(/[−–—]/g, "-")
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\(\s*corrected from[^)]*\)/g, " ")
    .replace(/(°\s*c|℃|\bc)\s*(?:±|\+\/-)\s*\d+(?:\.\d+)?\s*(?:°\s*c\b|℃|°|c\b)?/g, "$1")
    .replace(/\s*(?:±|\+\/-)\s*\d+(?:\.\d+)?/g, "");

const RATE = /(\d+(?:\.\d+)?)\s*(?:°|℃|deg(?:ree)?s?\.?)?\s*[ck]?\s*(?:\/|per)\s*min(?:ute)?\b/g;
const DEGREE = "(?:°\\s*c?\\b|°|℃|deg(?:ree)?s?\\.?(?:\\s*c\\b|\\s*celsius)?|c\\b|celsius)";

// {list: the different temperatures, range: written as "a to b"}
function temperaturesIn(s) {
  const t = s.replace(RATE, " ").replace(new RegExp(`(?:ambient|room|t?room temp(?:erature)?)[^\\d;,]{0,20}[-+]?\\s*\\d+(?:\\.\\d+)?\\s*${DEGREE}`, "g"), " ");
  const found = [];
  let range = false;
  const signed = (sign, n) => (sign === "-" ? -Number(n) : Number(n));
  const rest = t.replace(
    new RegExp(`([-+]?)\\s*${N}\\s*${DEGREE}?\\s*(?:to|and|~|/|-)\\s*([-+]?)\\s*${N}\\s*${DEGREE}`, "g"),
    (_, s1, a, s2, b) => {
      found.push(signed(s1, a), signed(s2, b));
      range = true;
      return " ";
    },
  );
  for (const m of rest.matchAll(new RegExp(`([-+]?)\\s*${N}\\s*${DEGREE}`, "g"))) found.push(signed(m[1], m[2]));
  return { list: [...new Set(found)].sort((a, b) => a - b), range };
}

// The test times, without limits and pauses ("within 2 h", "last 30 min", "2 min transfer")
const NOT_BEFORE = /(?:last|first|every|within|after|before|<|≤|>|less than|up to|max(?:imum)?(?: of)?|transfer(?: time)?|transition(?: time)?|traversed in|interval(?:s)?(?: of)?|\d\s*(?:to|-))\s*:?\s*$/;
const NOT_AFTER = /^\s*(?:after\b|before\b|interval|transfer|transition|to\s+\d|-\s*\d|(?:\/|per)\s*cycle)/;
function testTimes(s) {
  const out = [];
  let unclear = false;
  for (const m of s.matchAll(new RegExp(T, "g"))) {
    if (NOT_BEFORE.test(s.slice(Math.max(0, m.index - 24), m.index)) || NOT_AFTER.test(s.slice(m.index + m[0].length))) {
      if (/\d\s*(?:to|-)\s*$/.test(s.slice(0, m.index)) || /^\s*(?:to|-)\s*\d/.test(s.slice(m.index + m[0].length))) unclear = true; // "24 to 1000 hours"
      continue;
    }
    out.push(minutesOf(m[1], m[2]));
  }
  return unclear ? [] : out;
}

// "Duration: 24 hours" before any other time
const durationIn = (s) => only(times(s, `duration[^\\d;]{0,25}${T}(?!\\s*(?:to|-)\\s*\\d)`).filter((x) => testTimes(s).includes(x))) ?? only(testTimes(s));

function cyclesIn(s) {
  const t = s.replace(/(?:last|first)\s*\d+\s*(?:[a-z]+\s+)?cycles?/g, " ");
  return only([
    ...all(t, "(\\d+)\\s*(?:nos?\\.?\\s*)?(?:of\\s*)?(?:consecutive |thermal |temperature |complete |full |continuous )?cycles?\\b", (m) => Number(m[1])),
    ...all(t, "cycles?\\s*(?:[:=-]|is|are)\\s*(\\d+)(?!\\s*(?:h|min|°))", (m) => Number(m[1])),
  ].filter((n) => n > 0));
}

const DWELL = "(?:dwell|soak|hold|exposure|stabili[sz]ation)";
const dwellIn = (s) =>
  only([
    ...times(s, `${DWELL}[^\\d;+]{0,25}${T}`),
    ...times(s, `${T}[^\\d;,+]{0,12}${DWELL}`),
    ...times(s, `${T}\\s*(?:at|on|in)\\s*(?:each|both|every)\\b`),
    ...times(s, `${T}\\s*at\\s*[-+]?\\s*\\d`),
  ]);

const DIRECTIONS = /(?:vertical|lateral|longitudinal|transverse|horizontal|perpendicular)/g;
function axesIn(s) {
  const n = only(all(s, "(\\d)\\s*-?\\s*(?:mutually |orthogonal |perpendicular |major |different )*ax[ie]s\\b", (m) => Number(m[1])).filter((x) => x >= 1 && x <= 6));
  if (n) return n;
  if (/\bx\b.{0,8}\by\b.{0,10}\bz\b/.test(s)) return 3;
  const named = new Set(s.match(DIRECTIONS) || []);
  return named.size === 1 && /(?:vertical|lateral|longitudinal|transverse|horizontal)\s*(?:direction|axis)/.test(s) && !/\b(?:each|per|all)\s*(?:the\s*)?(?:\d\s*)?(?:ax[ie]s|directions?)\b/.test(s) ? 1 : null;
}

function perAxis(s, out) {
  let axes = axesIn(s);
  const AXIS = "(?:axis|axes|direction)";
  let each = only([...times(s, `${T}\\s*(?:\\/|per|each|(?:in|for|on)\\s*(?:each|every))\\s*${AXIS}`), ...times(s, `(?:per|each|every)\\s*${AXIS}[^\\d;,.(]{0,15}${T}`)]);
  if (each == null) {
    // "8 hours in perpendicular direction and 8 hours in longitudinal direction"
    const named = times(s, `${T}\\s*(?:in|for)\\s*(?:the\\s*)?[a-z]+\\s*(?:direction|axis)`);
    if (named.length > 1 && only(named) != null) {
      each = named[0];
      axes = axes || named.length;
    }
  }
  if (each == null && axes) {
    const total = only([...times(s, `total(?:l?ing)?(?:\\s*(?:test|time|duration|of))*[^\\d;,.]{0,12}${T}`), ...times(s, `${T}\\s*(?:in\\s*)?total`)]);
    if (total != null) each = total / axes;
    else if (axes === 1) each = only(testTimes(s));
  }
  if (axes) out.axes = axes;
  if (each) out.minutes_per_axis = Math.round(each * 100) / 100;
}

const PULSE = "(?:shocks?|bumps?|pulses?)";
const NOT_TIME = `(?![\\d.]|\\s*(?:${TIME_UNIT}|ms|msec|hz|g|mm|kg)\\b)`;
function pulsesIn(s, axes) {
  const counted = (pattern) => all(s, pattern, (m) => Number(m[1])).filter((n) => n > 0);
  const total = only([
    ...counted(`total[^\\d;,]{0,25}(\\d+)${NOT_TIME}`),
    ...counted(`(\\d+)\\s*(?:nos?\\.?\\s*)?(?:${PULSE}\\s*)?(?:in\\s*)?total`),
    ...counted(`(?:number|no|nos)\\.?\\s*of\\s*${PULSE}\\s*[:=-]?\\s*(\\d+)${NOT_TIME}`),
  ]);
  if (total) return total;
  const per = (what) => only(counted(`(\\d+)\\s*${PULSE}\\s*(?:\\/|per|each|(?:in|on|for)\\s*(?:each|every))\\s*${what}`));
  const face = per("(?:face|side)");
  if (face) return face * 6;
  const axis = per("ax[ie]s");
  if (axis) return axes ? axis * axes : null;
  if (per("direction")) return /\b6\s*directions/.test(s) ? per("direction") * 6 : null;
  return only(counted(`(\\d+)\\s*${PULSE}\\b(?!\\s*(?:\\/|per|each|in each|on each))`));
}

/**
 * @param {string} text   the customer's wording of the test
 * @param {string} code   test type code
 * @param {string} method how the hours are worked out (durationCalculator METHODS)
 * @returns {object} values by parameter name; only the clearly written ones
 */
function writtenValues(text, code, method) {
  const s = clean(text);
  const out = {};
  const set = (key, v) => {
    if (v !== null && v !== undefined) out[key] = v;
  };
  const rates = all(s, RATE.source, (m) => Number(m[1])).filter((n) => n > 0);
  const temps = temperaturesIn(s);

  if (method === "steady" || method === "cycling") if (rates.length) out.ramp_rate = Math.min(...rates); // "5 or 10": the slower, so the hours are not too low
  if (method === "steady") {
    if (temps.list.length === 1) out.target_temp = temps.list[0];
    else if (temps.list.length === 2 && temps.range) set("target_temp", { HT: temps.list[1], BURNIN: temps.list[1], LT: temps.list[0] }[code]);
    set("duration_min", durationIn(s));
    set("cycles", cyclesIn(s));
  } else if (method === "cycling" || method === "shock") {
    if (temps.list.length === 2) [out.low_temp, out.high_temp] = temps.list;
    set("dwell_min", dwellIn(s));
    set("cycles", cyclesIn(s));
    if (method === "shock") {
      const MOVE = "(?:transfer|transition|change\\s*over)";
      const minutes = only([...times(s, `${MOVE}(?:\\s*time)?[^\\d;,]{0,15}${T}`), ...times(s, `${T}[^\\d;,+]{0,12}${MOVE}`)]);
      if (minutes != null) out.transition_sec = Math.round(minutes * 60);
    }
  } else if (method === "per_axis") {
    perAxis(s, out);
    if (PULSE_TYPES.includes(code)) set("pulses", pulsesIn(s, out.axes));
  } else if (method === "fixed") {
    const spray = s.match(new RegExp(`${T}[^+;]{0,40}(?:spray|salt|fog)[^+;]{0,20}\\+\\s*${T}[^;,+]{0,20}dry`));
    if (spray) out.duration_min = minutesOf(spray[1], spray[2]) + minutesOf(spray[3], spray[4]);
    // A dwell, a time per axis or the time of one cycle is not the whole test
    const perCycle = only(times(s, `${T}\\s*(?:\\/|per|each)\\s*cycle`));
    const cycles = cyclesIn(s);
    if (!spray && perCycle && cycles) out.duration_min = perCycle;
    else if (!spray && !cycles && !new RegExp(`${DWELL}|\\bax[ie]s\\b`).test(s)) set("duration_min", durationIn(s));
    if (cycles && out.duration_min) out.runs = cycles;
  }
  return sensible(out, text);
}

// "16-12-2026 (05pm) to 17-12-2026 (01pm)", "15-12-2026 (07pm to 03am)": the chamber time
// the customer asks for, or a total ("72 hours straight") → {hours, text}
const DATE = "(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})";
const CLOCK = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?";
function bookedTime(text) {
  const s = String(text || "").toLowerCase().replace(/[−–—]/g, "-");
  const m = s.match(new RegExp(`${DATE}\\s*,?\\s*\\(?\\s*${CLOCK}\\s*\\)?\\s*(?:to|-)\\s*(?:${DATE}\\s*,?\\s*)?\\(?\\s*${CLOCK}(?![\\d-/.])`));
  if (m) {
    const [, d1, m1, y1, h1, min1, ap1, d2, m2, y2, h2, min2, ap2] = m;
    const hour = (h, ap) => (ap ? (Number(h) % 12) + (ap === "pm" ? 12 : 0) : Number(h));
    const clear = (ap1 || min1) && (ap2 || min2); // a time, not just a number
    const start = Date.UTC(y1, m1 - 1, d1, hour(h1, ap1), Number(min1 || 0));
    let end = Date.UTC(y2 || y1, (m2 || m1) - 1, d2 || d1, hour(h2, ap2), Number(min2 || 0));
    if (!d2 && end <= start) end += 24 * 3600 * 1000; // over midnight
    const hours = (end - start) / 3600000;
    if (clear && hours > 0 && hours <= 24 * 60) return { hours: Math.ceil(hours - 1e-9), text: `the customer's slot, ${m[0].replace(/[()]/g, "").trim()}` };
  }
  const total = clean(text).match(new RegExp(`${T}\\s*(?:straight|continuous(?:ly)?|non-?\\s*stop|in total|total)`));
  if (total) return { hours: Math.ceil(minutesOf(total[1], total[2]) / 60 - 1e-9), text: "the total time the customer gave" };
  return null;
}

// "IP56" = dust IP5X + water IPX6: what each digit means is fixed by IEC 60529.
// [{name, code}], or null without a code or with several ("IP67 / IP69K")
const SOLIDS = { 1: "IP1X_4X", 2: "IP1X_4X", 3: "IP1X_4X", 4: "IP1X_4X", 5: "DUST", 6: "DUST" };
const WATER = { 1: "IPX1_4", 2: "IPX1_4", 3: "IPX1_4", 4: "IPX1_4", 5: "IPX5", 6: "IPX6", 7: "IPX7_8", 8: "IPX7_8", "9K": "IPX9K" };
function ipParts(text) {
  const codes = [...new Set([...String(text || "").matchAll(/\bIP\s*-?\s*([0-6X])\s*([0-8X]|9K?)(?![\dA-Z])/gi)].map((m) => `${m[1]}|${m[2]}`.toUpperCase().replace(/9$/, "9K")))];
  if (codes.length !== 1) return null;
  const [solid, water] = codes[0].split("|");
  const parts = [];
  if (SOLIDS[solid]) parts.push({ name: `IP${solid}X (${solid >= 5 ? "dust" : "solid objects"})`, code: SOLIDS[solid] });
  if (WATER[water]) parts.push({ name: `IPX${water} (water)`, code: WATER[water] });
  return parts.length ? parts : null;
}

module.exports = { writtenValues, bookedTime, ipParts };
