// The full feasibility check of one test: which chamber, how many batches, can it
// reach the ramp rate with this load, is the vibration machine strong enough, is the
// chamber free to use (maintenance, calibration). Rules only, no AI and no database.
//
// chamberFit.js first finds the chambers that take the units (size, weight,
// temperatures). This file looks at the whole load (every unit × its quantity) in
// those chambers and picks the best one:
//   verdict  can     nothing found against it
//            check   a person has to look (a chamber under maintenance, an expired
//                    calibration, little vibration force left, more than one batch …)
//            cannot  not as asked: too big, too heavy, too fast, too strong
//   checks       what was compared, with the numbers, so a tester can verify it:
//                ok, check, no (not possible), unknown (not given) or note (for information)
//   suggestions  values the customer did not give (ramp rate, axes) and the number of
//                batches. They count only after a tester accepts them.
//
// A value that is not known is said to be not known, never assumed.

const { VIBRATION_TYPES, TEMPERATURE_TYPES } = require("./chamberFit");
const { PULSE_TYPES, loadLimitsOf } = require("../masterData/durationCalculator");
const { rampRatesIn } = require("./valuesCheck");

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const positive = (v) => (num(v) > 0 ? num(v) : null);
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const list = (items, max = 4) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Above this part of a machine's force a person checks it: the moving table and the
// fixture are also shaken, and their weight is not recorded
const FORCE_MARGIN = 0.5;
// A chamber note that reports a problem (other notes are only shown)
const PROBLEM_NOTE = /\b(issue|problem|fault|faulty|not working|breakdown)\b/i;
const noteOf = (c) => String(c.special_notes || "").replace(/\s+/g, " ").trim();
const MAX_ITEMS = 2000; // units packed one by one; more than this is not worked out

/* ------------------------------ Vibration level ------------------------------ */

const DECIMAL = "(\\d+(?:\\.\\d+)?)";
const largest = (matches) => {
  const all = matches.map(Number).filter((n) => n > 0);
  return all.length ? Math.max(...all) : null;
};

/**
 * gRMS of a profile written as a rise, a flat part and a fall, e.g. "20-80 Hz
 * +3 dB/octave, 80-350 Hz 0.04 g²/Hz, 350-2000 Hz -3 dB/octave" (= 6.06 gRMS).
 * null when the text is anything else.
 */
function profileGrms(text) {
  const s = String(text || "").toLowerCase().replace(/[–—−]/g, "-").replace(/(\d),(\d{3})\b/g, "$1$2");
  const levels = [...new Set([...s.matchAll(new RegExp(`${DECIMAL}\\s*g\\s*(?:²|\\^?2)\\s*/\\s*hz`, "g"))].map((m) => Number(m[1])))];
  if (levels.length !== 1) return null;
  const ranges = [...s.matchAll(new RegExp(`${DECIMAL}\\s*(k?hz)?\\s*(?:-|to)\\s*${DECIMAL}\\s*(k?hz)`, "g"))]
    .map((m) => [Number(m[1]) * (m[2] === "khz" ? 1000 : 1), Number(m[3]) * (m[4] === "khz" ? 1000 : 1)])
    .sort((a, b) => a[0] - b[0]);
  const up = s.match(new RegExp(`\\+\\s*${DECIMAL}\\s*db`));
  const down = s.match(new RegExp(`-\\s*${DECIMAL}\\s*db`));
  if (ranges.length !== 3 || !up || !down) return null;
  const [[f1, f2], [f2b, f3], [f3b, f4]] = ranges;
  if (f2 !== f2b || f3 !== f3b || !(f1 > 0 && f1 < f2 && f2 < f3 && f3 < f4)) return null;
  // dB per octave -> exponent of the power density: 3 dB/octave is proportional to f
  const slope = (f, exponent, a, b) => (Math.abs(exponent + 1) < 1e-3 ? f * Math.log(b / a) : (f * ((b / f) ** (exponent + 1) - (a / f) ** (exponent + 1))) / (exponent + 1));
  const exponent = (db) => {
    const n = db / (10 * Math.log10(2));
    return Math.abs(Math.abs(n) - Math.round(Math.abs(n))) < 0.01 ? Math.round(n) : n;
  };
  const area = levels[0] * (slope(f2, exponent(Number(up[1])), f1, f2) + (f3 - f2) + slope(f3, -exponent(Number(down[1])), f3, f4));
  return round(Math.sqrt(area), 2);
}

/**
 * The highest vibration level written in the request, in g.
 * @returns {{g: number, text: string} | null}
 */
function gLevelIn(text, code) {
  const s = String(text || "").toLowerCase();
  if (!PULSE_TYPES.includes(code)) {
    const rms = largest([
      ...[...s.matchAll(new RegExp(`${DECIMAL}\\s*g\\s*\\(?\\s*r\\.?m\\.?s`, "g"))].map((m) => m[1]),
      ...[...s.matchAll(new RegExp(`rms\\s*[=:]?\\s*${DECIMAL}\\s*g(?![a-z])`, "g"))].map((m) => m[1]),
    ]);
    if (rms) return { g: rms, text: `${rms} gRMS` };
    const worked = profileGrms(s);
    if (worked) return { g: worked, text: `${worked} gRMS (worked out from the profile)` };
    const peak = largest([...s.matchAll(new RegExp(`${DECIMAL}\\s*g\\s*\\(?\\s*(?:peak|pk)`, "g"))].map((m) => m[1]));
    return peak ? { g: peak, text: `${peak} g peak` } : null;
  }
  // Shock and bump: the level next to a pulse time ("40 g, 11 ms"), so a weight in grams is not taken for it
  const pulse = largest([...s.matchAll(new RegExp(`${DECIMAL}\\s*g(?![a-z²^]|2\\s*/)[^.;\\d]{0,25}${DECIMAL}\\s*(?:m\\s?s|msec|millisec)`, "g"))].map((m) => m[1]));
  return pulse ? { g: pulse, text: `${pulse} g` } : null;
}

/* ----------------------------------- Load ------------------------------------ */

/** Everything to be tested together: each unit × its quantity */
function loadOf(units) {
  const counted = units.map((u) => ({ ...u, count: u.quantity || 1 }));
  const noWeight = counted.filter((u) => !u.weight);
  const noCount = counted.filter((u) => !u.quantity);
  const pieces = counted.reduce((n, u) => n + u.count, 0);
  const known = counted.filter((u) => u.weight);
  const kg = round(known.reduce((n, u) => n + u.weight * u.count, 0), 2);
  const parts = known.map((u) => `${u.count} × ${u.name} ${u.weight} kg`);
  return {
    units: counted,
    pieces,
    kg: noWeight.length ? null : kg,
    heaviest: known.length ? Math.max(...known.map((u) => u.weight)) : null,
    text: parts.length ? `${list(parts)}${parts.length > 1 || pieces > 1 ? ` = ${kg} kg` : ""}` : "",
    noWeight: noWeight.map((u) => u.name),
    noCount: noCount.map((u) => u.name),
  };
}

// Fewest batches with at most `limit` kg in each (heaviest units first); null when one
// unit alone is over the limit, or there are too many to pack
function batchesByWeight(load, limit) {
  if (load.kg == null || !limit || load.heaviest > limit) return null;
  if (load.kg <= limit) return 1;
  if (load.pieces > MAX_ITEMS) return Math.ceil(load.kg / limit);
  const items = load.units.flatMap((u) => Array(u.count).fill(u.weight)).sort((a, b) => b - a);
  const room = [];
  for (const kg of items) {
    const i = room.findIndex((r) => r + 1e-9 >= kg);
    if (i < 0) room.push(limit - kg);
    else room[i] -= kg;
  }
  return room.length;
}

// Batches by the room the units take, side by side in rows (no turning on edge);
// null when a size is missing or a unit only fits diagonally
function batchesBySize(load, c) {
  const box = [c.length_cm, c.width_cm, c.height_cm].map(positive);
  if (!box.every(Boolean)) return null;
  const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let full = 0;
  for (const u of load.units) {
    if (u.dims.some((d) => !d)) return null;
    const fit = Math.max(...ORDERS.map((o) => o.reduce((n, side, i) => n * Math.floor(box[i] / u.dims[side]), 1)));
    if (!fit) return null;
    full += u.count / fit;
  }
  return Math.max(1, Math.ceil(full - 1e-9));
}

// The heaviest load a chamber takes at this ramp rate: {kg, rate}; kg null = not
// recorded; null = the chamber is not that fast
function limitAtRamp(c, rate) {
  const max = positive(c.max_load_kg);
  if (!rate) return { kg: max };
  const limits = loadLimitsOf(c);
  if (limits.length) {
    const fast = limits.filter((l) => l.rate >= rate);
    return fast.length ? { kg: Math.max(...fast.map((l) => l.kg)) } : null;
  }
  const own = positive(c.temp_ramp_rate);
  return own && own < rate ? null : { kg: max, unknown: !own };
}

const fastestOf = (chambers) => {
  const rates = chambers.flatMap((c) => [...loadLimitsOf(c).map((l) => l.rate), positive(c.temp_ramp_rate)]).filter(Boolean);
  return rates.length ? Math.max(...rates) : null;
};

/* ---------------------------------- One chamber ------------------------------- */

const shortName = (c) => c.chamber_id || c.chamber_name;
const showDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// How one chamber does with the whole load. no: it can't as asked; look: a person checks
function tryChamber(c, { load, rate, level, code }) {
  const out = { c, batches: null, why: "", no: [], look: [], state: [] };
  const counts = [];
  if (VIBRATION_TYPES.has(code)) {
    const force = positive(c.vib_force_kgf);
    const maxG = positive(c.vibration_max_g);
    if (level && maxG && level.g > maxG) out.no.push({ kind: "g", text: `${level.text} is above ${shortName(c)}'s ${maxG} g` });
    if (level && force && load.heaviest) {
      const most = force / level.g; // kg that can be shaken at this level
      const all = load.kg != null ? round(load.kg * level.g, 0) : null;
      const one = round(load.heaviest * level.g, 0);
      if (load.heaviest > most) out.no.push({ kind: "force", text: `${load.heaviest} kg × ${level.g} g = ${one} kgf is more than ${shortName(c)}'s ${force} kgf` });
      else {
        const n = batchesByWeight(load, most);
        if (n) counts.push({ n, why: `${load.kg} kg × ${level.g} g = ${all} kgf, ${shortName(c)} has ${force} kgf` });
        const perBatch = n && load.kg != null ? load.kg / n : load.heaviest;
        out.force = { needed: round(perBatch * level.g, 0), has: force, left: round(most - perBatch, 0) };
        if (out.force.needed > force * FORCE_MARGIN) out.look.push(`only ${out.force.left} kg is left for the moving table and fixture at ${level.g} g`);
      }
    }
  }
  if (!VIBRATION_TYPES.has(code) || code === "COMB") {
    const limit = limitAtRamp(c, rate);
    const atRate = rate ? ` at ${rate} °C/min` : "";
    if (!limit) out.no.push({ kind: "ramp", text: `${rate} °C/min is faster than ${shortName(c)} (${fastestOf([c])} °C/min)` });
    else if (limit.kg && load.heaviest > limit.kg) out.no.push({ kind: "ramp", text: `${shortName(c)} takes up to ${limit.kg} kg${atRate}, one unit is ${load.heaviest} kg` });
    else {
      const n = batchesByWeight(load, limit.kg);
      if (n) counts.push({ n, why: `${shortName(c)} takes up to ${limit.kg} kg${atRate}` });
      const bySize = batchesBySize(load, c);
      if (bySize) counts.push({ n: bySize, why: `${plural(load.pieces, "unit")} in ${shortName(c)} (${[c.length_cm, c.width_cm, c.height_cm].map(num).join(" × ")} cm)` });
      if (limit.unknown) out.look.push(`no ramp rate is recorded for ${shortName(c)}`);
    }
  }
  if (!counts.length && load.pieces === 1 && !load.noCount.length) counts.push({ n: 1, why: "one unit" });
  if (counts.length) {
    const most = counts.reduce((a, b) => (b.n > a.n ? b : a));
    out.batches = most.n;
    out.why = most.why;
  }
  // Can it be used now?
  for (const part of c.parts || [c]) {
    if (part.chamber_status && part.chamber_status !== "Good") out.state.push({ rank: 2, text: `${shortName(part)} is ${part.chamber_status.toLowerCase()}` });
    if (part.calibration_state === "expired") out.state.push({ rank: 1, text: `${shortName(part)}'s calibration expired on ${showDate(part.calibration_due_date)}` });
    if (PROBLEM_NOTE.test(part.special_notes || "")) out.state.push({ rank: 1, text: `${shortName(part)} has a problem noted ("${noteOf(part).slice(0, 80)}${noteOf(part).length > 80 ? "…" : ""}")` });
  }
  return out;
}

// What the chamber can do that this test does not need, so that a dry heat test is not
// put in a humidity chamber when a dry heat chamber is free
const unused = (c, code, coldest) =>
  (positive(c.humidity_max_rh) && !["DH", "CATH", "SALT"].includes(code) ? 1 : 0) +
  (positive(c.altitude_max_m) && !["ALT", "CATH"].includes(code) ? 1 : 0) +
  (num(c.temp_min_celsius) < 0 && coldest != null && coldest > num(c.temp_min_celsius) && coldest >= 0 ? 1 : 0);

// A chamber named after the test (DUST CHAMBER, THERMAL SHOCK-01) is the one for it, also
// when others are linked to the test type
const namedFor = (c, typeName) => {
  const wordsOf = (s) => new Set(String(s || "").toUpperCase().match(/[A-Z]{3,}/g) || []);
  const name = wordsOf(c.chamber_name);
  return [...wordsOf(typeName)].filter((w) => w !== "TEST" && name.has(w)).length;
};

const volume = (c) => [c.length_cm, c.width_cm, c.height_cm].map(positive).reduce((a, b) => (a && b ? a * b : null), 1) || positive(c.vib_force_kgf) || 0;
const stateRank = (o) => o.state.reduce((n, s) => n + s.rank, 0);

// Best first: can do it, named after the test, free to use, fewest batches, nothing to look at, NABL, made for
// this kind of test, then the smallest that does it
const better = (code, coldest, typeName) => (a, b) =>
  a.no.length - b.no.length ||
  namedFor(b.c, typeName) - namedFor(a.c, typeName) ||
  stateRank(a) - stateRank(b) ||
  (a.batches || 1) - (b.batches || 1) ||
  a.look.length - b.look.length ||
  (b.c.is_nabl_accredited ? 1 : 0) - (a.c.is_nabl_accredited ? 1 : 0) ||
  unused(a.c, code, coldest) - unused(b.c, code, coldest) ||
  volume(a.c) - volume(b.c);

/**
 * Machines used together for a combined test ("Used together with" on the TS1
 * Chambers page), each pair as one chamber with the limits of both.
 */
function combinedChambers(all) {
  const byId = new Map(all.map((c) => [String(c.chamber_id).toUpperCase(), c]));
  const pairs = [];
  for (const v of all) {
    const t = v.combined_with ? byId.get(String(v.combined_with).trim().toUpperCase()) : null;
    if (!t || t === v) continue;
    const loads = [v.max_load_kg, t.max_load_kg].map(positive).filter(Boolean);
    const either = (k) => t[k] ?? v[k];
    pairs.push({
      id: `${v.id}+${t.id}`,
      chamber_id: `${v.chamber_id} + ${t.chamber_id}`,
      chamber_name: `${v.chamber_name} + ${t.chamber_name}`,
      is_nabl_accredited: v.is_nabl_accredited && t.is_nabl_accredited ? 1 : 0,
      ...Object.fromEntries(["length_cm", "width_cm", "height_cm", "temp_min_celsius", "temp_max_celsius", "temp_ramp_rate", "load_limits"].map((k) => [k, either(k)])),
      ...Object.fromEntries(["vib_force_kgf", "vib_table_length_mm", "vib_table_width_mm", "vibration_max_g"].map((k) => [k, v[k] ?? t[k]])),
      max_load_kg: loads.length ? Math.min(...loads) : null,
      parts: [v, t],
    });
  }
  return pairs;
}

/* ---------------------------------- The check --------------------------------- */

const TOO_BIG = "Unit too big or heavy for our chambers";
const BEYOND = "Beyond our range (temperature, humidity, vibration, frequency…)";

/**
 * @param fit      result of chamberFit.fitOf(), with usable chambers
 * @param units    from chamberFit.unitsOf()
 * @param values   the values of the test (customer's, or accepted by a tester)
 * @param code     test type code
 * @param typeName its name
 * @param text     the customer's wording (level, alternative ramp rates)
 * @param method   how the hours are worked out (durationCalculator METHODS)
 * @param usual    the lab's usual values of the test type (Test Durations): {axes, ramp_rate}
 * @param standard {name, ramp_rate} rule of the standard asked for, if there is one
 * @returns {{verdict, headline, chamber, batches, checks, suggestions, future_reason, future_detail}}
 */
function feasibilityOf({ fit, units, values = {}, code, typeName = "", text = "", method = null, usual = {}, standard = null }) {
  const out = { verdict: null, headline: "", chamber: null, batches: null, checks: [], suggestions: [], future_reason: null, future_detail: null };
  const check = (label, state, line) => out.checks.push({ label, state, text: line });
  if (!fit?.result) return out; // no chamber is linked to this test type: the team decides
  const load = loadOf(units);
  const loadText = [
    load.text || "weight not given",
    load.text && load.noWeight.length ? `weight not given for ${list(load.noWeight)}` : "",
    load.noCount.length && units.length ? `quantity not given${load.noCount.length < units.length ? ` for ${list(load.noCount)}` : ""}, counted as 1` : "",
  ]
    .filter(Boolean)
    .join("; ");

  if (fit.result === "cannot") {
    const size = fit.kinds?.some((k) => k === "size" || k === "weight");
    check(size ? "Size and weight" : "Temperature", "no", fit.reasons.join("; "));
    return { ...out, verdict: "cannot", headline: fit.reasons.join("; "), future_reason: size ? TOO_BIG : BEYOND, future_detail: fit.reasons.join("; ") };
  }
  check("Size, weight and temperature", fit.result === "check" ? "check" : fit.unchecked.length ? "unknown" : "ok", [fit.result === "check" ? fit.reasons.join("; ") : `Fits ${list(fit.usable.map(shortName))}`, ...fit.unchecked].join("; "));

  const vibration = VIBRATION_TYPES.has(code);
  const hot = TEMPERATURE_TYPES.has(code) && ["steady", "cycling"].includes(method);
  const wanted = hot ? Math.max(...["ramp_rate", "ramp_up_rate", "ramp_down_rate"].map((k) => num(values[k]) || 0)) || null : null;
  const level = vibration ? gLevelIn(text, code) : null;

  const temps = ["target_temp", "high_temp", "low_temp"].map((k) => num(values[k])).filter((v) => v !== null);
  const order = better(code, temps.length ? Math.min(...temps) : null, typeName);
  const options = fit.usable.map((c) => tryChamber(c, { load, rate: wanted, level, code })).sort(order);
  const best = options[0];
  const possible = options.filter((o) => !o.no.length);
  const failing = !possible.length;

  if (hot) {
    if (wanted) {
      const tooFast = failing && best.no.find((n) => n.kind === "ramp");
      const fastest = fastestOf(fit.usable);
      if (tooFast) check("Ramp rate", "no", fastest && wanted > fastest ? `${wanted} °C/min is faster than our chambers (${fastest} °C/min at most)` : tooFast.text);
      else check("Ramp rate", "ok", `${wanted} °C/min in ${list(possible.map((o) => shortName(o.c)))}`);
    } else check("Ramp rate", "unknown", "Not given");
    // "5 or 10 °C/min": what each choice means for us
    const asked = [...new Set(rampRatesIn(text))].sort((a, b) => a - b);
    if (asked.length > 1 && asked.length < 5 && wanted) {
      const each = asked.map((rate) => {
        const o = fit.usable.map((c) => tryChamber(c, { load, rate, level, code })).sort(order)[0];
        return `${rate} °C/min: ${o.no.length ? "not possible" : o.batches ? `${plural(o.batches, "batch", "batches")} in ${shortName(o.c)}` : `possible in ${shortName(o.c)}`}`;
      });
      check("Rates in the request", "check", `${each.join("; ")}. Hours use ${wanted} °C/min`);
    }
  }
  if (vibration) {
    if (!level) check("Vibration force", "unknown", `${PULSE_TYPES.includes(code) ? "Shock level (g)" : "Vibration level (gRMS)"} not found in the request`);
    else if (failing && best.no.some((n) => n.kind !== "ramp")) check("Vibration force", "no", best.no.map((n) => n.text).join("; "));
    else if (!best.force) check("Vibration force", "unknown", `${level.text}; ${load.heaviest ? "no force is recorded for the machine" : "weight not given, so the force can't be worked out"}`);
    else
      check(
        "Vibration force",
        best.look.length ? "check" : "ok",
        `${level.text}: needs ${best.force.needed} of ${shortName(best.c)}'s ${best.force.has} kgf for the units; the moving table and fixture come on top (${best.force.left} kg left for them)`,
      );
  }
  if (failing) {
    const detail = best.no.map((n) => n.text).join("; ");
    const line = out.checks.filter((x) => x.state === "no").map((x) => x.text).join("; ") || detail;
    if (!out.checks.some((x) => x.state === "no")) check("Load", "no", detail);
    return { ...out, verdict: "cannot", headline: `Not as asked: ${line}`, future_reason: BEYOND, future_detail: line };
  }

  // Load and batches
  const batchKey = { per_axis: "units", fixed: "runs", steady: "batches", cycling: "batches", shock: "batches" }[method];
  const accepted = num(values[batchKey]) || 1;
  out.chamber = { name: shortName(best.c), full_name: best.c.chamber_name, nabl: !!best.c.is_nabl_accredited };
  out.batches = best.batches;
  const more = best.batches > 1;
  const enough = !more || accepted >= best.batches;
  check("Load and batches", best.batches == null ? "unknown" : enough ? "ok" : "check", `${loadText}. ${best.batches == null ? "Batches not worked out" : `${more ? `At least ${best.batches} batches` : "1 batch"}: ${best.why}`}${vibration && load.pieces > 1 ? ". How many go on the table at once depends on the fixture" : ""}`);

  // The chamber itself
  const others = possible.filter((o) => o !== best);
  const skipped = [...others.filter((o) => o.state.length).map((o) => o.state.map((s) => s.text).join(", ")), ...options.filter((o) => o.no.length).map((o) => o.no[0].text)];
  check(
    "Suggested chamber",
    best.state.length ? "check" : "ok",
    [
      `${shortName(best.c)}${best.state.length ? `, but ${best.state.map((s) => s.text).join(" and ")}` : ""}`,
      others.filter((o) => !o.state.length).length ? `also possible: ${list(others.filter((o) => !o.state.length).map((o) => shortName(o.c)))}` : "",
      skipped.length ? `not suggested: ${list(skipped)}` : "",
    ]
      .filter(Boolean)
      .join("; "),
  );
  for (const part of best.c.parts || [best.c]) if (noteOf(part) && !PROBLEM_NOTE.test(noteOf(part))) check(`Note on ${shortName(part)}`, "note", noteOf(part));

  // Values a tester can accept
  if (hot && !wanted && method) {
    const own = slowestOf(best.c);
    if (standard?.ramp_rate) out.suggestions.push({ key: "ramp_rate", value: num(standard.ramp_rate), text: `Ramp rate ${num(standard.ramp_rate)} °C/min`, why: `usual for ${standard.name}` });
    else if (positive(usual.ramp_rate)) out.suggestions.push({ key: "ramp_rate", value: num(usual.ramp_rate), text: `Ramp rate ${num(usual.ramp_rate)} °C/min`, why: "our usual for this test" });
    else if (own) out.suggestions.push({ key: "ramp_rate", value: own, text: `Ramp rate ${own} °C/min`, why: `what ${shortName(best.c)} does with any load; no rate is recorded for the standard` });
  }
  const perAxis = method === "per_axis" && num(values.axes) == null && num(values.pulses) == null;
  if (perAxis && num(usual.axes) && (num(values.minutes_per_axis) || num(values.pulses_per_axis)))
    out.suggestions.push({ key: "axes", value: num(usual.axes), text: `${num(usual.axes)} axes`, why: "our usual for this test" });
  if (!enough && batchKey) out.suggestions.push({ key: batchKey, value: best.batches, text: `${best.batches} batches, one after another`, why: `${best.why}; the hours are multiplied` });

  const open = out.checks.filter((x) => x.state === "check");
  out.verdict = open.length ? "check" : "can";
  out.headline = `${shortName(best.c)}${best.batches ? `, ${plural(best.batches, "batch", "batches")}` : ""}`;
  return out;
}

// The ramp a chamber does with any load it takes (the slowest one recorded, so that the
// hours are not too low)
function slowestOf(c) {
  const limits = loadLimitsOf(c);
  return limits.length ? Math.min(...limits.map((l) => l.rate)) : positive(c.temp_ramp_rate);
}

module.exports = { feasibilityOf, combinedChambers, gLevelIn, profileGrms, loadOf, batchesByWeight, batchesBySize };
