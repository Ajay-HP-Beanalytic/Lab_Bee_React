/**
 * Reading a data logger / chamber controller file (CSV or Excel) into graph series.
 *
 * Times are kept as "wall clock" milliseconds: the date and time as written in the file, stored
 * as if it were UTC and always formatted with the UTC getters, so the computer's time zone never
 * shifts a label.
 */
import * as XLSX from "xlsx";

export const ROW_NUMBER = "__row";

// ---- Reading the file ---------------------------------------------------------------

const isDateFormat = (z) => {
  try {
    return !!z && XLSX.SSF.is_date(z);
  } catch {
    return false;
  }
};

// An Excel date number (days since 1899-12-30) as wall clock ms
const serialToMs = (serial) => Math.round((serial - 25569) * 86400000);

/** The sheets of a CSV / Excel file: [{ name, rows: [[cell, ...], ...] }] */
export async function readWorkbook(file) {
  const csv = /\.(csv|txt|tsv)$/i.test(file.name);
  let wb;
  if (csv) {
    // as text: SheetJS would read 03/11/26 the American way (11 March)
    const text = await file.text();
    wb = XLSX.read(text, { type: "string", raw: true });
  } else {
    wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: false, cellNF: true });
  }
  return wb.SheetNames.map((name) => ({ name, rows: sheetRows(wb.Sheets[name]) })).filter((s) => s.rows.length);
}

// Cells: a number, a string, or { ms, kind } for an Excel date / time cell
function sheetRows(ws) {
  if (!ws || !ws["!ref"]) return [];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const rows = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (!cell || cell.v == null || cell.v === "") row.push(null);
      else if (cell.t === "n" && isDateFormat(cell.z)) {
        const v = cell.v;
        // a time of day alone is a fraction of a day (22:00 = 0.9167), not a date
        if (v < 1) row.push({ ms: Math.round(v * 86400000), kind: "time" });
        else row.push({ ms: serialToMs(v), kind: Number.isInteger(v) ? "date" : "datetime" });
      } else if (cell.t === "d") row.push({ ms: cell.v.getTime() - cell.v.getTimezoneOffset() * 60000, kind: "datetime" });
      else if (cell.t === "n") row.push(cell.v);
      else row.push(String(cell.v).trim());
    }
    while (row.length && row[row.length - 1] == null) row.pop();
    rows.push(row);
  }
  return rows;
}

// ---- Values -------------------------------------------------------------------------

const NUMBER = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(?:°?\s*[a-zA-Z%°/]{0,6})?\s*$/;

export function numberOf(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/,(?=\d{3}\b)/g, "").match(NUMBER);
  return m ? parseFloat(m[1]) : null;
}

const DATE_TIME =
  /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*([AaPp][Mm])?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const TIME_ONLY = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?\s*([AaPp][Mm])?$/;

const hour24 = (h, ampm) => {
  if (!ampm) return h;
  const pm = /p/i.test(ampm);
  return (h % 12) + (pm ? 12 : 0);
};
const fullYear = (y) => (y < 100 ? 2000 + y : y);

/**
 * A text date / time -> { ms, kind } or null. dayFirst: 03/11/26 is 3 November (the lab's way)
 * or March 11. A year written first (2026-11-03) is always year-month-day.
 */
export function parseTimeText(text, dayFirst = true) {
  if (typeof text !== "string") return null;
  const s = text.trim();
  let m = s.match(DATE_TIME);
  if (m) {
    const [a, b, c] = [m[1], m[2], m[3]].map(Number);
    let y;
    let mo;
    let d;
    if (m[1].length === 4) [y, mo, d] = [a, b, c];
    else if (dayFirst) [d, mo, y] = [a, b, fullYear(c)];
    else [mo, d, y] = [a, b, fullYear(c)];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const hasTime = m[4] != null;
    const ms = Date.UTC(
      y,
      mo - 1,
      d,
      hasTime ? hour24(Number(m[4]), m[8]) : 0,
      hasTime ? Number(m[5]) : 0,
      m[6] ? Number(m[6]) : 0,
      m[7] ? Math.round(Number(`0.${m[7]}`) * 1000) : 0
    );
    return { ms, kind: hasTime ? "datetime" : "date" };
  }
  m = s.match(TIME_ONLY);
  if (m) {
    const ms = ((hour24(Number(m[1]), m[5]) * 60 + Number(m[2])) * 60 + (m[3] ? Number(m[3]) : 0)) * 1000 + (m[4] ? Math.round(Number(`0.${m[4]}`) * 1000) : 0);
    return { ms, kind: "time" };
  }
  return null;
}

const timeOf = (v, dayFirst) => (v && typeof v === "object" && "ms" in v ? v : parseTimeText(v, dayFirst));

/** Day first or month first, from the text dates of a column: a first part over 12 means day first */
export function guessDayFirst(rows) {
  let dayFirst = 0;
  let monthFirst = 0;
  for (const row of rows.slice(0, 3000)) {
    for (const v of row) {
      if (typeof v !== "string") continue;
      const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/);
      if (!m) continue;
      if (Number(m[1]) > 12) dayFirst += 1;
      if (Number(m[2]) > 12) monthFirst += 1;
    }
  }
  return monthFirst > dayFirst ? false : true;
}

// ---- Finding the table in the sheet ---------------------------------------------------

const filled = (row) => row.filter((v) => v != null && v !== "").length;
const isValue = (v, dayFirst) => numberOf(v) != null || timeOf(v, dayFirst) != null;
const valueCount = (row, dayFirst) => row.filter((v) => isValue(v, dayFirst)).length;

// The first row of data: it and the next two rows are mostly numbers / times (at least 2 values)
function dataStart(rows, dayFirst) {
  for (let i = 0; i < Math.min(rows.length, 300); i += 1) {
    const ok = (r) => r && valueCount(r, dayFirst) >= 2 && valueCount(r, dayFirst) >= filled(r) * 0.6;
    if (ok(rows[i]) && (i + 1 >= rows.length || ok(rows[i + 1])) && (i + 2 >= rows.length || ok(rows[i + 2]))) return i;
  }
  return -1;
}

/**
 * The columns of a sheet. Returns
 *   { columns: [{ index, name, type: "time"|"date"|"clock"|"number"|"text" }], start, dayFirst, header }
 */
export function analyseSheet(rows, dayFirstChoice = "auto") {
  const dayFirst = dayFirstChoice === "auto" ? guessDayFirst(rows) : dayFirstChoice === "day";
  const start = dataStart(rows, dayFirst);
  if (start < 0) return { columns: [], start: -1, dayFirst, header: null };
  const header = start > 0 && filled(rows[start - 1]) >= 2 && valueCount(rows[start - 1], dayFirst) < filled(rows[start - 1]) ? rows[start - 1] : null;
  const sample = rows.slice(start, start + 400);
  const width = Math.max(...sample.map((r) => r.length), header ? header.length : 0);
  const columns = [];
  for (let c = 0; c < width; c += 1) {
    const vals = sample.map((r) => r[c]).filter((v) => v != null && v !== "");
    if (!vals.length) continue;
    const times = vals.map((v) => timeOf(v, dayFirst));
    const share = (n) => n / vals.length;
    const kinds = (k) => times.filter((t) => t && t.kind === k).length;
    let type = "text";
    if (share(times.filter(Boolean).length) >= 0.8) {
      if (share(kinds("time")) >= 0.8) type = "clock";
      else if (share(kinds("date")) >= 0.8) type = "date";
      else type = "time";
    } else if (share(vals.filter((v) => numberOf(v) != null).length) >= 0.8) type = "number";
    const raw = header && header[c] != null ? String(header[c] && header[c].ms != null ? "" : header[c]).trim() : "";
    columns.push({ index: c, name: raw || `Column ${c + 1}`, type });
  }
  return { columns, start, dayFirst, header };
}

const TIME_NAME = /date|time|stamp|clock/i;
const COUNTER_NAME = /^(s\.?\s*no\.?|sl\.?\s*no\.?|no\.?|sr\.?\s*no\.?|index|#|sample|record|row|scan)$/i;

/**
 * The likely X axis: a date-and-time column, or a date column with a time column beside it,
 * else the row number. Returns { x: index | ROW_NUMBER, clock: index | null }
 */
export function guessX(columns) {
  const full = columns.find((c) => c.type === "time");
  if (full) return { x: full.index, clock: null };
  const date = columns.find((c) => c.type === "date");
  const clock = columns.find((c) => c.type === "clock");
  if (date) return { x: date.index, clock: clock ? clock.index : null };
  if (clock) return { x: clock.index, clock: null };
  const named = columns.find((c) => c.type === "number" && TIME_NAME.test(c.name));
  if (named) return { x: named.index, clock: null };
  return { x: ROW_NUMBER, clock: null };
}

/** The columns that are drawn by default: the numbers that aren't the X axis or a row counter */
export function guessSeries(columns, x) {
  return columns.filter((c) => c.type === "number" && c.index !== x && !COUNTER_NAME.test(c.name.trim())).map((c) => c.index);
}

// ---- Building the points ------------------------------------------------------------

/**
 * Points of every column: { xs: number[], kind: "time"|"number", ys: { [index]: (number|null)[] } }
 * Rows without an X value are left out. A clock column without a date counts days on when the time
 * goes back (a log over midnight).
 */
export function buildData(rows, analysis, { x, clock }, seriesIdx) {
  const { start, dayFirst, columns } = analysis;
  const xCol = columns.find((c) => c.index === x);
  const kind = x === ROW_NUMBER ? "number" : xCol && xCol.type !== "number" ? "time" : "number";
  const xs = [];
  const ys = Object.fromEntries(seriesIdx.map((i) => [i, []]));
  let dayOffset = 0;
  let lastClock = null;
  for (let r = start, n = 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || !filled(row)) continue;
    let xv = null;
    if (x === ROW_NUMBER) xv = n;
    else if (kind === "number") xv = numberOf(row[x]);
    else {
      const t = timeOf(row[x], dayFirst);
      if (t) {
        xv = t.ms;
        if (t.kind === "date" && clock != null) {
          const c = timeOf(row[clock], dayFirst);
          if (c) xv += c.kind === "time" ? c.ms : c.ms % 86400000;
        } else if (t.kind === "time") {
          // a clock column alone: count days on over midnight
          if (lastClock != null && t.ms < lastClock - 3600000) dayOffset += 86400000;
          lastClock = t.ms;
          xv = t.ms + dayOffset;
        }
      }
    }
    if (xv == null) continue;
    n += 1;
    xs.push(xv);
    for (const i of seriesIdx) ys[i].push(numberOf(row[i]));
  }
  // clock-only logs: label them as times of day (day 0 = 1 Jan 1970)
  return { xs, kind, clockOnly: kind === "time" && xCol?.type === "clock", ys };
}

/**
 * At most `limit` points of a series for drawing, keeping each bucket's lowest and highest value
 * so short spikes and dips still show.
 */
export function thin(xs, ys, limit = 4000) {
  const n = xs.length;
  if (n <= limit) return xs.map((x, i) => ({ x, y: ys[i] }));
  const buckets = Math.floor(limit / 2);
  const size = n / buckets;
  const out = [];
  for (let b = 0; b < buckets; b += 1) {
    const from = Math.floor(b * size);
    const to = Math.min(n, Math.floor((b + 1) * size));
    let lo = -1;
    let hi = -1;
    for (let i = from; i < to; i += 1) {
      if (ys[i] == null) continue;
      if (lo < 0 || ys[i] < ys[lo]) lo = i;
      if (hi < 0 || ys[i] > ys[hi]) hi = i;
    }
    if (lo < 0) {
      out.push({ x: xs[from], y: null });
      continue;
    }
    const pick = lo === hi ? [lo] : lo < hi ? [lo, hi] : [hi, lo];
    for (const i of pick) out.push({ x: xs[i], y: ys[i] });
  }
  return out;
}

// ---- Labels -----------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");

export const LABEL_FORMATS = [
  { id: "DD/MM/YY HH:mm", label: "03/11/26 13:30 (as in our reports)" },
  { id: "DD-MM-YYYY HH:mm", label: "03-11-2026 13:30" },
  { id: "DD/MM HH:mm", label: "03/11 13:30" },
  { id: "HH:mm", label: "13:30" },
  { id: "HH:mm:ss", label: "13:30:05" },
  { id: "elapsed", label: "Hours from the start (0:00, 1:30 ...)" },
];

/** A wall clock ms as the chosen label. start: the first time (for "elapsed") */
export function formatTime(ms, format, start = 0) {
  const d = new Date(ms);
  const [D, M, Y, h, m, s] = [d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()];
  switch (format) {
    case "DD-MM-YYYY HH:mm":
      return `${pad(D)}-${pad(M)}-${Y} ${pad(h)}:${pad(m)}`;
    case "DD/MM HH:mm":
      return `${pad(D)}/${pad(M)} ${pad(h)}:${pad(m)}`;
    case "HH:mm":
      return `${pad(h)}:${pad(m)}`;
    case "HH:mm:ss":
      return `${pad(h)}:${pad(m)}:${pad(s)}`;
    case "elapsed": {
      const mins = Math.round((ms - start) / 60000);
      return `${Math.floor(mins / 60)}:${pad(mins % 60)}`;
    }
    default:
      return `${pad(D)}/${pad(M)}/${String(Y).slice(-2)} ${pad(h)}:${pad(m)}`;
  }
}

const trimNumber = (v) => String(Math.round(v * 1000) / 1000);
export const formatNumber = trimNumber;
