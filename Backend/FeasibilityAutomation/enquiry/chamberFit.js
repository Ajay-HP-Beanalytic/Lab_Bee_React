// Can our chambers take a test of an enquiry? Rules only, no AI.
//
// Every unit the test is for is checked (not only the first one) against the size,
// weight and temperature limits of the chambers linked to the test type
// (chamber_test_types). The result says what is certain and what is not:
//   can     every unit has a chamber that takes it, as far as the values given go
//   check   a person has to look: a unit fits only diagonally, is longer than the
//           vibration table or fits nowhere while the others do, or a limit of the
//           chamber is not recorded
//   cannot  no unit fits in any chamber
// "unchecked" lists what could not be compared because it was not given.
//
// A chamber without the data a test needs (a vibration machine linked to thermal
// cycling has no temperature limits) never counts as a chamber that can do it.

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const positive = (v) => (num(v) > 0 ? num(v) : null);
const largestFirst = (a) => [...a].sort((x, y) => y - x);
const list = (items, max = 4) => (items.length > max ? `${items.slice(0, max).join(", ")} and ${items.length - max} more` : items.join(", "));
const words = (s) => ` ${String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

const VIBRATION_TYPES = new Set(["VIB", "SHOCK", "BUMP", "COMB"]);
const TEMPERATURE_TYPES = new Set(["HT", "LT", "TC", "TSH", "DH", "BURNIN", "TSTEP", "CATH", "COMB"]);

const unitFrom = (name, l, w, h, kg, quantity) => ({ name: name || "the unit", dims: [l, w, h].map(positive), weight: positive(kg), quantity: positive(quantity) });

/**
 * The units a test is for: those named in applies_to, or all of them when it
 * names none of them (better to check one too many than to miss one).
 */
function unitsOf(t, euts = []) {
  const own = unitFrom(t.eut_name, t.eut_length_cm, t.eut_width_cm, t.eut_height_cm, t.eut_weight_kg, t.eut_quantity);
  if (!euts?.length) return [own];
  const unit = (e) => unitFrom(e.eut_name, e.length_cm, e.width_cm, e.height_cm, e.weight_kg, e.quantity);
  if (euts.length === 1) return [unit(euts[0])];
  const asked = words(t.applies_to);
  const named = euts.filter((e) => words(e.eut_name).trim() && asked.includes(words(e.eut_name)));
  if (named.length) return named.map(unit);
  const linked = asked.trim() && !/ all /.test(asked) ? euts.filter((e) => e.id === t.eut_id) : [];
  return (linked.length ? linked : euts).map(unit);
}

// Does a p × q rectangle fit in an a × b one, turned if needed?
function turnedFits(p, q, a, b) {
  [p, q] = largestFirst([p, q]);
  [a, b] = largestFirst([a, b]);
  if (p <= a) return q <= b;
  const room = p * p + q * q - a * a;
  return q <= b && b >= (2 * p * q * a + (p * p - q * q) * Math.sqrt(room)) / (p * p + q * q);
}

// "yes", "turned" (only diagonally) or "no"
function sizeFit(dims, box) {
  const unit = largestFirst(dims);
  const room = largestFirst(box);
  if (unit.every((d, i) => d <= room[i])) return "yes";
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      if (unit[i] > room[j]) continue; // this side along that side of the chamber, the other two turned
      const [p, q] = unit.filter((_, k) => k !== i);
      const [a, b] = room.filter((_, k) => k !== j);
      if (turnedFits(p, q, a, b)) return "turned";
    }
  return "no";
}

// What stops a chamber (no) and what a person has to look at (doubt), for one unit
function compare(c, u, temps, code) {
  const no = new Set();
  const doubt = [];
  const gaps = new Set(); // limits of the chamber that are not recorded
  const box = [c.length_cm, c.width_cm, c.height_cm].map(positive);
  const hasBox = box.every(Boolean);
  const table = Math.max(positive(c.vib_table_length_mm) || 0, positive(c.vib_table_width_mm) || 0) / 10;
  if (!hasBox && !table) gaps.add("size");
  if (!positive(c.max_load_kg)) gaps.add("weight");

  const known = u.dims.filter(Boolean);
  if (hasBox && known.length) {
    // a side that was not given is left out of the comparison, and listed as not checked
    const fit = sizeFit(u.dims.map((d) => d || 0), box);
    if (fit === "no") no.add("size");
    if (fit === "turned") doubt.push({ kind: "turned" });
  } else if (!hasBox && table && known.length && Math.max(...known) > table) {
    doubt.push({ kind: "table", table });
  }
  if (u.weight && positive(c.max_load_kg) && u.weight > num(c.max_load_kg)) no.add("weight");

  const [lowest, highest] = [num(c.temp_min_celsius), num(c.temp_max_celsius)];
  if (temps.length) {
    if (highest !== null && Math.max(...temps) > highest) no.add("high");
    if (lowest !== null && Math.min(...temps) < lowest) no.add("low");
  }
  const noTemperature = TEMPERATURE_TYPES.has(code) && lowest === null && highest === null;
  if (noTemperature || (temps.length && (highest === null || lowest === null) && TEMPERATURE_TYPES.has(code))) {
    doubt.push({ kind: "data", what: noTemperature ? "temperature limits" : highest === null ? "maximum temperature" : "minimum temperature" });
  }
  const noVibration = VIBRATION_TYPES.has(code) && !positive(c.vib_force_kgf);
  if (noVibration) doubt.push({ kind: "data", what: "vibration data" });
  return { c, no, doubt, gaps, wrongKind: noTemperature || noVibration };
}

const sizeText = (u) => `${u.name} (${u.dims.map((d) => d ?? "?").join(" × ")} cm)`;

// Why no chamber can take a unit, in words
function whyNot(results, u, temps) {
  const why = [];
  const nobody = (kind) => results.every((r) => r.no.has(kind));
  const best = (key, pick, none) => pick(...results.map((r) => num(r.c[key]) ?? none));
  if (nobody("size")) {
    const [big] = results.map((r) => [r.c.length_cm, r.c.width_cm, r.c.height_cm].map(num)).sort((a, b) => b[0] * b[1] * b[2] - a[0] * a[1] * a[2]);
    why.push(`${sizeText(u)} is bigger than every chamber (largest ${big.join(" × ")} cm)`);
  }
  if (nobody("weight")) why.push(`${u.name} (${u.weight} kg) is heavier than any chamber takes (max ${best("max_load_kg", Math.max, 0)} kg)`);
  if (nobody("high")) why.push(`${Math.max(...temps)} °C is above every chamber (max ${best("temp_max_celsius", Math.max, -Infinity)} °C)`);
  if (nobody("low")) why.push(`${Math.min(...temps)} °C is below every chamber (min ${best("temp_min_celsius", Math.min, Infinity)} °C)`);
  if (!why.length) why.push(`no single chamber meets the size, weight and temperatures together for ${u.name}`);
  return why;
}

// What a person has to look at before a unit goes in one of these chambers, in words
function whyCheck(maybe, u) {
  const why = [];
  const having = (test) => maybe.filter((r) => r.doubt.some(test));
  const names = (rs) => list(rs.map((r) => r.c.chamber_name));
  const turned = having((d) => d.kind === "turned");
  if (turned.length) why.push(`${sizeText(u)} is longer than the chambers inside; it may fit diagonally in ${names(turned)}`);
  const tables = maybe.flatMap((r) => r.doubt.filter((d) => d.kind === "table").map((d) => d.table));
  if (tables.length) why.push(`${sizeText(u)} is longer than the vibration table (largest ${Math.max(...tables)} cm); check the fixture`);
  for (const what of new Set(maybe.flatMap((r) => r.doubt.filter((d) => d.kind === "data").map((d) => d.what))))
    why.push(`No ${what} recorded for ${names(having((d) => d.what === what))}`);
  return why;
}

/**
 * @param chambers chambers linked to the test type
 * @param units    from unitsOf()
 * @param values   the customer's values (temperatures…)
 * @param code     test type code
 * @returns {{result: 'can'|'check'|'cannot'|null, reasons: string[], unchecked: string[], chambers: string[], usable: object[], kinds: string[]}}
 *   kinds: what stopped the chambers when none takes it (size, weight, high, low)
 *   result null: no chamber is linked to this test type, so nothing was compared
 */
function fitOf(chambers, units, values, code) {
  if (!chambers.length) return { result: null, reasons: [], unchecked: [], chambers: [], usable: [], kinds: [] };
  const temps = ["target_temp", "high_temp", "low_temp"].map((k) => num(values?.[k])).filter((v) => v !== null);

  const perUnit = units.map((u) => {
    const all = chambers.map((c) => compare(c, u, temps, code));
    // Chambers without the data this kind of test needs count only when there is no other
    const right = all.filter((r) => !r.wrongKind);
    const results = right.length ? right : all;
    const possible = results.filter((r) => r.no.size === 0);
    const fits = possible.filter((r) => !r.doubt.length);
    if (fits.length) return { result: "can", used: fits, reasons: [] };
    if (possible.length) return { result: "check", used: possible, reasons: whyCheck(possible, u) };
    return { result: "cannot", used: [], reasons: whyNot(results, u, temps), kinds: results.flatMap((r) => [...r.no]) };
  });

  // Chambers that take every unit, or else every chamber that takes one of them
  const used = [...new Map(perUnit.flatMap((x) => x.used).map((r) => [r.c, r])).values()];
  const takesAll = used.filter((r) => perUnit.every((x) => x.used.some((y) => y.c === r.c)));
  const usable = takesAll.length ? takesAll : used;
  const names = usable.map((r) => r.c.chamber_name);

  const unchecked = [];
  // what: "size" / "weight"; limit: how the chamber's own limit is called
  const compared = (what, missing, limit) => {
    const who = units.filter(missing);
    if (who.length) unchecked.push(`${what} not given${who.length < units.length ? ` (${list(who.map((u) => u.name))})` : ""}`);
    if (who.length < units.length && usable.length && usable.every((r) => r.gaps.has(what))) unchecked.push(`${limit} not recorded for ${list(names)}`);
  };
  compared("size", (u) => u.dims.some((d) => !d), "size limit");
  compared("weight", (u) => !u.weight, "maximum load");
  if (TEMPERATURE_TYPES.has(code) && !temps.length) unchecked.push("temperature not given");

  const every = (r) => perUnit.every((x) => x.result === r);
  const result = every("can") ? "can" : every("cannot") ? "cannot" : "check";
  const reasons = result === "can" ? [`Can be done in: ${list(names)}`] : [...new Set(perUnit.flatMap((x) => x.reasons))];
  return { result, reasons, unchecked, chambers: names, usable: usable.map((r) => r.c), kinds: [...new Set(perUnit.flatMap((x) => x.kinds || []))] };
}

module.exports = { unitsOf, fitOf, sizeFit, VIBRATION_TYPES, TEMPERATURE_TYPES };
