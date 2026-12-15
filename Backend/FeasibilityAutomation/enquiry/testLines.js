// Quote lines of an enquiry: one per requested test (feasibility_request_tests),
// with its test type, the values the hours are worked out from, the hours and
// the price. Shown and edited in the enquiry ("Tests & hours"), and used for the
// draft quote (draftQuote.js).
//
//  - Clearly written values ("10 min/axis", "-40 to +70 °C, 10 cycles") are read by rules
//    (writtenValues.js); they win over the AI's and work without it.
//  - The AI reads the test type and the customer's other values from the request
//    (when the enquiry arrives, see readQueue.js, or on request). A request that is really
//    several tests ("IP67" = IP6X dust + IPX7 immersion) is split into lines.
//  - Hours come from Test Durations with the customer's values only: test
//    conditions are never assumed (missing ones are listed to ask the customer),
//    only the lab's own buffer / minimum come from the master data.
//  - Can we do it, in which chamber and in how many batches: rules, no AI
//    (chamberFit.js, feasibilityPlan.js). A value the customer did not give can be
//    suggested; it counts only after a tester accepts it, and the quote says so.
//  - Testers can correct the type and values, enter the hours themselves (with
//    a reason), split lines or leave a test out of the quote. Their values are
//    never overwritten by the AI.

const { db } = require("../../db");
const { forFeature } = require("../intake/claudeClient");
const { isLocalAi, isOffline } = require("../intake/localAi");
const { keepWrittenValues, pulseRateIn, sensible } = require("./valuesCheck");
const { writtenValues, bookedTime, ipParts } = require("./writtenValues");
const { createMatcher } = require("../masterData/testNameMatcher");
const { calculatePrice } = require("../masterData/priceCalculator");
const { PARAMS, METHODS } = require("../masterData/durationCalculator");
const { durationFor, cleanParams } = require("../TestDurationsAPI");
const { loadNablContext, nablOf } = require("./nablCheck");
const { unitsOf, fitOf } = require("./chamberFit");
const { feasibilityOf } = require("./feasibilityPlan");
const { squash } = require("../standards/standardsLibrary");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

const SAC_NO = "998346"; // testing services, as on the quotations

// Department of a test from its discipline (email AI) or portal category
const DEPARTMENTS = { environmental: "TS1", mechanical: "TS1", ingress_protection: "TS1", climatic: "TS1", ts1: "TS1", emi_emc: "TS2", rf: "TS2", emi: "TS2", emc: "TS2", ts2_emi: "TS2", ts2: "TS2" };
const departmentOf = (t) => DEPARTMENTS[String(t.test_category || "").toLowerCase()] || null;

// Every duration parameter the AI may fill (all methods, without buffer / minimum)
const PARAM_KEYS = [...new Map(Object.values(PARAMS).flat().map((p) => [p[0], p])).values()];

const labelOf = (key) => PARAM_KEYS.find(([k]) => k === key)?.[1] || key;
const PULSE_TYPES = ["SHOCK", "BUMP"];

const SYSTEM_PROMPT = `You prepare test lines for a quotation of BE Analytic Solutions, an environmental (TS1) and EMI/EMC (TS2) test laboratory.
For each requested test you get its name, standard, conditions and unit under test. Return its parts:
- Normally one part. If the request is really several separate tests that are done and priced separately (e.g. "IP67" = IP6X dust + IPX7 immersion; "thermal cycling and damp heat"), return one part per separate test.
  A test marked do_not_split is already one part of a split request (part_of): return exactly one part for it.
- name: the part's short name (for a single part: the requested name as written).
- test_type_code: the one test type from the catalogue that the part is, from its department's list. Use "NONE" if none fits or it is unclear.
- values: the values needed to work out the chamber hours, ONLY those written in the request, as {name, value}. Never invent or assume a value, and never take one from the standard; leave out anything not stated.
  Units: temperatures in °C, ramp rates in °C/min, every duration in MINUTES (16 hrs = 960, 30 min = 30), transition_sec in seconds.
  steady tests (high / low temperature, damp heat, altitude, burn-in): target_temp, duration_min (time at the condition), ramp_rate, cycles (if repeated), extra_min (other fixed time, e.g. pressure change).
  temperature cycling: high_temp, low_temp, ramp_rate (or ramp_up_rate / ramp_down_rate), dwell_min (or dwell_high_min / dwell_low_min), cycles.
  thermal shock: high_temp, low_temp, transition_sec, dwell_min, cycles.
  vibration, mechanical shock, bump: axes (number of axes; "all six directions" = 6, "X, Y and Z" = 3), minutes_per_axis.
  mechanical shock and bump given as a number: pulses (shocks or bumps in total), or pulses_per_axis and axes when only the number per axis or face is given.
  fixed-duration tests (salt fog, dust, immersion, steps): duration_min (whole test), runs.
- start_from: for temperature cycling, "high" or "low" if the request says which extreme comes first, otherwise "not_stated".
- note: one short line on anything unclear, or a value the customer still has to give (empty if nothing).`;

// local: lists and texts get a limit, because the local model can run on for ever
// (Claude's structured outputs do not take these limits)
function outputSchema(codes, local = false) {
  const limit = (n) => (local ? { maxItems: n } : {});
  // not for the AI: the rate is read by pulseRateIn, the batches are worked out by feasibilityPlan
  const numberKeys = PARAM_KEYS.map(([k]) => k).filter((k) => !["start_from", "pulses_per_min", "batches"].includes(k));
  const part = {
    type: "object",
    properties: {
      name: { type: "string" },
      test_type_code: { type: "string", enum: [...codes, "NONE"] },
      values: {
        type: "array",
        ...limit(10),
        items: {
          type: "object",
          properties: { name: { type: "string", enum: numberKeys }, value: { type: "number" } },
          required: ["name", "value"],
          additionalProperties: false,
        },
      },
      start_from: { type: "string", enum: ["high", "low", "not_stated"] },
      note: { type: "string", ...(local && { maxLength: 200 }) },
    },
    required: ["name", "test_type_code", "values", "start_from", "note"],
    additionalProperties: false,
  };
  return {
    type: "object",
    properties: {
      tests: {
        type: "array",
        ...limit(1),
        items: {
          type: "object",
          properties: { test_id: { type: "integer" }, parts: { type: "array", ...limit(6), items: part } },
          required: ["test_id", "parts"],
          additionalProperties: false,
        },
      },
    },
    required: ["tests"],
    additionalProperties: false,
  };
}

const loadTypes = () => query("SELECT id, code, name, department, aliases FROM test_types WHERE is_active = 1");
const loadPrices = () =>
  query(
    `SELECT p.*, l.test_type_id FROM test_prices p JOIN test_price_test_types l ON l.price_id = p.id
     WHERE p.is_active = 1 ORDER BY p.sort_order IS NULL, p.sort_order, p.code`,
  );

// A line made by splitting a combined request (the first part keeps the original row)
const isPart = (t) => !!(t.split_from || t.requested_as);

const aiAllowedFor = (request) => !request.is_confidential || request.confidential_handling === "ai";

// The customer's own wording of a test
const writtenText = (t) => [t.test_name, t.requested_as, t.procedure_or_category, t.special_requirements].filter(Boolean).join(" ");

// An enquiry is read once at a time: a second call waits for the one that is running
const reading = new Map();
const readValues = (requestId, options = {}) => {
  if (!reading.has(requestId)) reading.set(requestId, readNow(requestId, options).finally(() => reading.delete(requestId)));
  return reading.get(requestId);
};
const isReading = (requestId) => reading.has(requestId);

const byName = (tests, id) => tests.find((t) => t.id === id).test_name;

/**
 * AI: test type and the customer's values of the tests not read yet (force: also
 * those read before, but never those a person checked). Splits combined requests.
 * @returns {{read: number, split: number, model?: string}}
 */
async function readNow(requestId, { by = null, force = false } = {}) {
  const [request] = await query("SELECT * FROM feasibility_requests WHERE id = ?", [requestId]);
  if (!request) throw fail(404, "Enquiry not found");
  if (!aiAllowedFor(request)) throw fail(409, "Confidential enquiry: not sent to the AI. Enter the values yourself.");
  const tests = (await query("SELECT * FROM feasibility_request_tests WHERE request_id = ? ORDER BY id", [requestId])).filter((t) =>
    force ? t.values_source !== "person" : !t.values_source,
  );
  if (!tests.length) return { read: 0, split: 0 };

  const types = await loadTypes();
  const typeByCode = new Map(types.map((t) => [t.code, t]));
  const model = process.env.CLAUDE_QUOTE_MODEL || process.env.CLAUDE_INTAKE_MODEL || "claude-sonnet-5-5";
  const catalogue = types.map((t) => `${t.department} ${t.code}: ${t.name}${t.aliases ? ` (also: ${t.aliases})` : ""}`).join("\n");
  const local = isLocalAi();
  // The local model copied the example "16 hrs = 960" as a value, so it gets the rule only
  const prompt = local ? SYSTEM_PROMPT.replace("(16 hrs = 960, 30 min = 30)", "(hours x 60)") : SYSTEM_PROMPT;
  const ask = async (batch) => {
    const response = await forFeature("test_lines").messages.create({
      model,
      max_tokens: local ? 1500 : 8000, // one test needs about 200; the local model sometimes runs on
      system: [{ type: "text", text: `${prompt}\n\nTest type catalogue:\n${catalogue}`, cache_control: { type: "ephemeral" } }],
      output_config: { format: { type: "json_schema", schema: outputSchema(types.map((t) => t.code), local) } },
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            summary: request.technical_notes || "",
            tests: batch.map((t) => ({
              test_id: t.id,
              department: departmentOf(t),
              name: t.test_name,
              // A line split from a combined request: read as this part only, never split again
              ...(isPart(t) ? { part_of: t.requested_as, do_not_split: true } : {}),
              category: t.test_category,
              standard: [t.standard_reference, t.method_or_section, t.procedure_or_category].filter(Boolean).join(" · "),
              conditions: t.special_requirements,
              unit_under_test: t.eut_name,
              quantity: t.eut_quantity,
            })),
          }),
        },
      ],
    });
    const text = response.content.find((c) => c.type === "text");
    if (!text || response.stop_reason !== "end_turn") throw new Error(`No complete answer from the model (${response.stop_reason})`);
    return { tests: JSON.parse(text.text).tests, model: response.model || model };
  };

  // Claude reads all tests at once; the local model skips some, so it gets one at a time
  let usedModel = null; // stays empty when the rules were enough
  const answers = [];
  // An IP code says by itself which tests it is: no AI needed
  const byRule = new Map(tests.map((t) => [t.id, ipParts(t.test_name) || (isPart(t) ? null : ipParts(writtenText(t)))]).filter(([, parts]) => parts?.every((p) => typeByCode.has(p.code))));
  for (const [id, parts] of byRule) {
    answers.push({ test_id: id, parts: parts.map((p) => ({ name: parts.length > 1 ? p.name : byName(tests, id), test_type_code: p.code, values: [], start_from: "not_stated", note: "" })) });
  }
  const forAi = tests.filter((t) => !byRule.has(t.id));
  for (const batch of local ? forAi.map((t) => [t]) : forAi.length ? [forAi] : []) {
    let out;
    try {
      out = await ask(batch);
    } catch (err) {
      if (!local || isOffline(err)) throw err;
      console.error(`[tests] test ${batch[0].id} not read by the local AI: ${err.message}`); // stays unread, staff enter it
      continue;
    }
    usedModel = out.model;
    answers.push(...(local ? out.tests.slice(0, 1).map((r) => ({ ...r, test_id: batch[0].id })) : out.tests));
  }

  const byId = new Map(tests.map((t) => [t.id, t]));
  let read = 0;
  let split = 0;
  for (const r of answers) {
    const t = byId.get(r.test_id);
    if (!t || !r.parts?.length) continue;
    const lineOf = (p) => {
      let type = p.test_type_code === "NONE" ? null : typeByCode.get(p.test_type_code);
      if (type && departmentOf(t) && type.department !== departmentOf(t)) type = null;
      const read = Object.fromEntries((p.values || []).map((v) => [v.name, v.value]));
      const written = writtenText(t);
      let values = read;
      let removed = [];
      if (local) ({ values, removed } = keepWrittenValues(read, written));
      const rate = PULSE_TYPES.includes(type?.code) ? pulseRateIn(written) : null;
      if (rate) values.pulses_per_min = rate;
      if (p.start_from === "high" || p.start_from === "low") values.start_from = p.start_from;
      return {
        test_type_id: type?.id || null,
        quote_values: JSON.stringify(values),
        values_source: "ai",
        values_note: [p.note, removed.length ? `Left out, not found in the request: ${removed.map((k) => `${labelOf(k)} (${read[k]})`).join(", ")}` : ""].filter(Boolean).join(" · ").slice(0, 500) || null,
        values_by: by,
        values_at: new Date(),
      };
    };
    const parts = isPart(t) ? r.parts.slice(0, 1) : r.parts;
    // Not over a person's values saved while the AI was reading
    const save = (fields) => query("UPDATE feasibility_request_tests SET ? WHERE id = ? AND NOT (values_source <=> 'person')", [fields, t.id]);
    if (parts.length === 1) {
      if (!(await save(lineOf(parts[0]))).affectedRows) continue;
    } else {
      const requested = t.requested_as || t.test_name;
      const first = await save({ ...lineOf(parts[0]), test_name: String(parts[0].name || requested).slice(0, 500), requested_as: requested });
      if (!first.affectedRows) continue;
      for (const p of parts.slice(1)) await insertPart(t, String(p.name || requested).slice(0, 500), lineOf(p));
      split++;
    }
    read++;
  }
  if (split) await require("./workflow").refreshDepartments(requestId);
  await require("./workflow").logEvent(requestId, "tests_read", {
    userId: by,
    note: `${read} test(s) read${split ? `, ${split} split into separate tests` : ""}`,
  });
  return { read, split, model: usedModel };
}

// A new line copied from a requested test (split)
async function insertPart(t, name, fields = {}) {
  const { id, created_at, ...copy } = t; // eslint-disable-line no-unused-vars
  const row = {
    ...copy,
    test_name: name,
    requested_as: t.requested_as || t.test_name,
    split_from: t.split_from || t.id,
    test_type_id: null,
    quote_values: null,
    values_source: null,
    values_note: null,
    values_by: null,
    values_at: null,
    hours_override: null,
    hours_reason: null,
    quote_qty: null,
    quote_excluded: 0,
    accepted_values: null,
    ...fields,
  };
  if (row.quote_values && typeof row.quote_values !== "string") row.quote_values = JSON.stringify(row.quote_values);
  const res = await query("INSERT INTO feasibility_request_tests SET ?", [row]);
  return res.insertId;
}

const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const parsed = (json) => (typeof json === "string" ? JSON.parse(json || "{}") : json) || {};

// Values the system suggested and a tester accepted, in words for the quote
const ACCEPTED_TEXT = {
  ...Object.fromEntries(PARAM_KEYS.map(([key, label, unit]) => [key, (v) => `${label.replace(/ \(.*\)$/, "").toLowerCase()} ${v}${unit ? ` ${unit}` : ""}`])),
  ramp_rate: (v) => `ramp rate ${v} °C/min`,
  axes: (v) => `${v} axes`,
  batches: (v) => `${v} batches`,
  units: (v) => `${v} batches`,
  runs: (v) => `${v} batches`,
};
// Only those still in use: a value changed afterwards is the tester's own
const acceptedOf = (t, values) =>
  Object.entries(parsed(t.accepted_values))
    .filter(([key, a]) => ACCEPTED_TEXT[key] && num(a?.value) != null && num(values[key]) === num(a.value))
    .map(([key, a]) => ({ key, text: ACCEPTED_TEXT[key](num(a.value)), why: a.why || null }));

// "ESS - Thermal Cycling" and "ESS - Random Vibration" are one kind of test each; only
// both together need the combined vibration and temperature set-up
const combinedOr = (name) => {
  const vibration = /vibrat/i.test(name);
  const cycling = /(thermal|temperature)\s*cycl/i.test(name);
  return vibration === cycling ? "COMB" : vibration ? "VIB" : "TC";
};

// The values a line is worked out from. A person's are taken as they are; otherwise the
// clearly written ones (rules), then the AI's that belong to this kind of test.
function valuesOf(t, code, method) {
  const saved = parsed(t.quote_values);
  if (t.values_source === "person" || !method) return { values: saved, written: [] };
  const known = new Set((PARAMS[method] || []).map(([k]) => k));
  const text = writtenText(t);
  const rules = writtenValues(text, code, method);
  const rate = PULSE_TYPES.includes(code) ? pulseRateIn(text) : null;
  if (rate) rules.pulses_per_min = rate;
  const ai = Object.fromEntries(Object.entries(saved).filter(([k, v]) => known.has(k) && (num(v) !== 0 || /temp$/.test(k))));
  return { values: { ...sensible(ai, text), ...rules }, written: Object.keys(rules) };
}

// Values the customer did not give that a tester can accept: the ones the lab recorded in
// Test Durations (for the standard, else our usual), and the chamber time the customer booked
function missingSuggestions({ d, standard, usual, text, taken }) {
  const out = [];
  for (const key of d?.missingKeys || []) {
    if (taken.has(key)) continue;
    const from = num(standard?.[key]) != null ? standard : num(usual?.[key]) != null ? usual : null;
    if (!from) continue;
    const value = num(from[key]);
    out.push({ key, value, text: ACCEPTED_TEXT[key](value).replace(/^./, (c) => c.toUpperCase()), why: from === standard ? `usual for ${standard.name}` : "our usual for this test" });
  }
  const booked = d?.missing.length ? bookedTime(text) : null;
  if (booked) out.push({ key: "hours", value: booked.hours, text: `${booked.hours} h`, why: booked.text });
  return out;
}

// One line: type, price, hours and amount of a test row (saved or being edited)
async function computeLine(t, ctx) {
  const problems = [];
  let type = t.test_type_id ? ctx.typeById.get(Number(t.test_type_id)) : null;
  let typeBy = type ? (t.values_source === "person" ? "person" : "ai") : null;
  if (!type && !t.test_type_id) {
    const depts = departmentOf(t) ? [departmentOf(t)] : ["TS1", "TS2"];
    const codes = depts.flatMap((d) => ctx.match(t.test_name, d).codes);
    if (codes.length === 1) {
      type = ctx.typeByCode.get(codes[0] === "COMB" ? combinedOr(t.test_name) : codes[0]);
      typeBy = "name";
    }
  }
  const price = type ? ctx.prices.find((p) => p.test_type_id === type.id && p.department === type.department) : null;
  if (!type) problems.push("Test type not recognised - choose it");
  else if (!price) problems.push(`No price for ${type.name} in Test Pricing`);

  const { values, written } = valuesOf(t, type?.code, type ? ctx.methodOf.get(type.id) : null);
  const override = num(t.hours_override);
  let d = null;
  let working = null;
  let hours = null;
  if (price?.charged_per === "hour") {
    d = await durationFor({ testTypeId: type.id, params: values, customerSpecOnly: true });
    working = {
      method: d.method,
      method_label: METHODS[d.method] || d.method,
      steps: d.steps,
      cycleMinutes: d.cycleMinutes,
      cycles: d.cycles,
      minutes: d.minutes,
      hours: d.hours,
      billedHours: d.billedHours,
      missing: d.missing,
      defaults: d.defaults,
      notes: d.notes,
    };
    hours = override ?? d.billedHours;
  } else if (price?.charged_per === "unit") {
    if (num(t.quote_qty) == null) problems.push(`Charged per ${price.unit_label || "unit"} - enter the number of ${price.unit_label || "units"}`);
  }
  const quantity = num(t.quote_qty) ?? 1;
  const priced = price ? calculatePrice(price, { hours: hours ?? undefined, quantity }) : null;
  if (priced?.missing?.includes("purpose")) problems.push("Pre-compliance or compliance? The compliance rate is used");

  const qty = price?.charged_per === "hour" ? (hours == null ? null : priced.lines[0].qty) : priced ? priced.lines[0].qty : null;
  const euts = ctx.eutsByRequest.get(t.request_id);
  const units = unitsOf(t, euts);
  const fit = type ? fitOf(ctx.nabl.chambersByType.get(type.id) || [], units, values, type.code) : null;
  const nabl = nablOf(t, type?.id || null, values, ctx.nabl, euts, fit);
  const feasibility = feasibilityOf({
    fit,
    units,
    values,
    code: type?.code,
    typeName: type?.name,
    text: writtenText(t),
    method: working?.method || null,
    usual: type ? ctx.usualOf.get(type.id) : {},
    standard: type ? standardRuleOf(ctx.standardRules, type.id, t.standard_reference) : null,
  });
  // What is still missing, and the hours if the suggestions are accepted
  let estimate = null;
  if (d && hours == null) {
    feasibility.suggestions.push(
      ...missingSuggestions({
        d,
        standard: standardRuleOf(ctx.standardRules, type.id, t.standard_reference),
        usual: ctx.usualOf.get(type.id),
        text: writtenText(t),
        taken: new Set(feasibility.suggestions.map((s) => s.key)),
      }),
    );
    const fills = feasibility.suggestions.filter((s) => d.missingKeys.includes(s.key));
    const booked = feasibility.suggestions.find((s) => s.key === "hours");
    if (fills.length) {
      const e = await durationFor({ testTypeId: type.id, params: { ...values, ...Object.fromEntries(fills.map((s) => [s.key, s.value])) }, customerSpecOnly: true });
      if (e.billedHours != null) estimate = { hours: e.billedHours, with: fills.map((s) => s.text) };
    }
    // A ramp rate is no help while e.g. the temperature is missing: offered once it completes the hours
    if (!estimate) feasibility.suggestions = feasibility.suggestions.filter((s) => !fills.includes(s));
    if (!estimate && booked) estimate = { hours: booked.value, with: [booked.why] };
    if (estimate) estimate.amount = calculatePrice(price, { hours: estimate.hours, quantity }).amount;
    const ask = d.missing.filter((label) => !fills.some((s) => labelOf(s.key) === label));
    problems.unshift(
      estimate
        ? `Hours need one more step: accept ${estimate.with.join(", ").replace(/^./, (c) => c.toLowerCase())}, or ask the customer`
        : `Hours can't be worked out: the customer did not give ${list(ask.map((x) => x.replace(/^./, (c) => c.toLowerCase())))}`,
    );
  }
  if (!t.quote_excluded && !t.not_feasible) {
    if (feasibility.verdict === "cannot" && nabl.by !== "person") problems.push(`Can we do it? ${feasibility.headline}`);
    else if (feasibility.verdict === "check" && t.values_source !== "person")
      problems.push(...feasibility.checks.filter((c) => c.state === "check").map((c) => `${c.label}: ${c.text}`));
    if (nabl.suggested !== "not_feasible" && !nabl.status) problems.push("NABL or Non-NABL? Check and choose");
  }
  return {
    test_id: t.id,
    requested: t.requested_as || t.test_name,
    name: t.test_name,
    split_from: t.split_from || null,
    category: t.test_category,
    department: type?.department || departmentOf(t),
    standard: [t.standard_reference, t.method_or_section].filter(Boolean).join(" · ") || null,
    conditions: t.special_requirements || null,
    test_type_id: type?.id || null,
    test_type_code: type?.code || null,
    test_type_name: type?.name || null,
    type_by: typeBy,
    price_code: price?.code || null,
    price_name: price?.name || null,
    charged_per: price?.charged_per || null,
    unit: price ? (price.charged_per === "hour" ? "Hour" : price.charged_per === "test" ? "Test" : price.unit_label || "Unit") : "",
    rate: price ? priced.lines[0].rate : null,
    values,
    working,
    computed_hours: working?.billedHours ?? null,
    hours_override: override,
    hours_reason: t.hours_reason || null,
    qty,
    quote_qty: num(t.quote_qty),
    amount: price && qty != null ? priced.amount : null,
    minimum_applied: !!priced?.minimumApplied,
    excluded: !!t.quote_excluded,
    not_feasible: t.not_feasible || null,
    nabl,
    feasibility,
    accepted: acceptedOf(t, values),
    values_source: t.values_source || null,
    values_note: t.values_note || null,
    values_by_name: t.values_by_name || null,
    values_at: t.values_at || null,
    estimate,
    written,
    problems,
  };
}

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}` : items[0] || "the test values");

// The rule of the standard asked for (the longest name found in the customer's words):
// its values are only suggested, never used by themselves. "IEC 60068" without a part is the
// part for this test type (dry heat = IEC 60068-2-2), if only one is recorded.
function standardRuleOf(rules, typeId, reference) {
  const asked = squash(reference);
  if (!asked) return null;
  const own = rules.filter((r) => r.test_type_id === typeId);
  let [rule] = own.filter((r) => asked.includes(squash(r.standard))).sort((a, b) => squash(b.standard).length - squash(a.standard).length);
  if (!rule) {
    const family = own.filter((r) => /-\d+-\d+$/.test(r.standard) && new RegExp(`${squash(r.standard.replace(/-\d+-\d+$/, ""))}(?!\\d)`).test(asked));
    if (family.length === 1) [rule] = family;
  }
  return rule ? { name: rule.standard, ...parsed(rule.params) } : null;
}

async function context(requestIds) {
  const [types, prices, nabl, euts, rules] = await Promise.all([
    loadTypes(),
    loadPrices(),
    loadNablContext(),
    query("SELECT * FROM feasibility_request_euts WHERE request_id IN (?) ORDER BY id", [requestIds]),
    query("SELECT test_type_id, standard, method, params FROM test_duration_rules WHERE is_active = 1"),
  ]);
  const eutsByRequest = new Map();
  for (const e of euts) eutsByRequest.set(e.request_id, [...(eutsByRequest.get(e.request_id) || []), e]);
  return {
    eutsByRequest,
    types,
    prices,
    nabl,
    usualOf: new Map(rules.filter((r) => r.standard === "").map((r) => [r.test_type_id, parsed(r.params)])),
    methodOf: new Map(rules.filter((r) => r.standard === "").map((r) => [r.test_type_id, r.method])),
    standardRules: rules.filter((r) => r.standard !== ""),
    typeById: new Map(types.map((t) => [t.id, t])),
    typeByCode: new Map(types.map((t) => [t.code, t])),
    match: createMatcher(types),
  };
}

// not_feasible: why the testing team said the test can't be done (future scope register)
const loadTests = (requestIds) =>
  query(
    `SELECT t.*, u.name AS values_by_name,
            (SELECT CONCAT(f.reason, IF(f.detail IS NULL, '', CONCAT(' - ', f.detail)))
             FROM rfq_future_scope f WHERE f.test_id = t.id ORDER BY f.id DESC LIMIT 1) AS not_feasible
     FROM feasibility_request_tests t LEFT JOIN labbee_users u ON u.id = t.values_by
     WHERE t.request_id IN (?) ORDER BY t.request_id, COALESCE(t.split_from, t.id), t.id`,
    [requestIds],
  );

// A customer writing again names the same test differently ("Salt Spray", "Salt spray testing")
// or only moves its dates, and it would be quoted twice. The tests of a later email are compared
// with the earlier ones of the same type; a person decides whether it is the same.
function markRepeats(lines, tests) {
  const rows = new Map(tests.map((t) => [t.id, t]));
  const seen = []; // {line, time}
  const byTime = [...lines].sort((a, b) => new Date(rows.get(a.test_id).created_at) - new Date(rows.get(b.test_id).created_at));
  const used = new Map(); // later email -> earlier lines already matched
  for (const l of byTime) {
    const t = rows.get(l.test_id);
    if (!l.test_type_id || l.excluded || t.split_from || t.requested_as) continue;
    const time = new Date(t.created_at).getTime();
    const taken = used.get(time) || new Set();
    const first = seen.find((s) => time - s.time > 60000 && s.line.test_type_id === l.test_type_id && !taken.has(s.line.test_id) && (!t.eut_id || !s.eut || s.eut === t.eut_id));
    if (first) {
      used.set(time, taken.add(first.line.test_id));
      l.repeat_of = { test_id: first.line.test_id, name: first.line.name };
      l.problems.unshift(`From a later email: may be the same test as "${first.line.name}" above. If so, leave one of them out`);
    } else seen.push({ line: l, time, eut: t.eut_id });
  }
  return lines;
}

// All lines of an enquiry
async function linesFor(requestId) {
  const [tests, ctx] = await Promise.all([loadTests([requestId]), context([requestId])]);
  const lines = [];
  for (const t of tests) lines.push(await computeLine(t, ctx));
  return markRepeats(lines, tests);
}

// The lines of several enquiries (Excel export), each with its request_id
async function linesForMany(requestIds) {
  if (!requestIds.length) return [];
  const [tests, ctx] = await Promise.all([loadTests(requestIds), context(requestIds)]);
  const lines = [];
  for (const t of tests) {
    try {
      lines.push({ request_id: t.request_id, ...(await computeLine(t, ctx)) });
    } catch (err) {
      lines.push({ request_id: t.request_id, test_id: t.id, requested: t.requested_as || t.test_name, name: t.test_name, excluded: !!t.quote_excluded, not_feasible: t.not_feasible, problems: [err.message] });
    }
  }
  return lines;
}

async function loadTest(requestId, testId) {
  const [t] = await query("SELECT * FROM feasibility_request_tests WHERE id = ? AND request_id = ?", [testId, requestId]);
  if (!t) throw fail(404, "Test not found on this enquiry");
  return t;
}

// What a person entered, checked (shared by preview and save)
async function editedFields(body) {
  const out = {};
  if ("test_type_id" in body) {
    const id = parseInt(body.test_type_id) || null;
    if (id && !(await query("SELECT id FROM test_types WHERE id = ?", [id])).length) throw fail(400, "Unknown test type");
    out.test_type_id = id;
  }
  if ("values" in body) {
    const { start_from: startFrom, ...rest } = body.values || {};
    const values = cleanParams(rest);
    for (const k of ["buffer_hours", "min_hours"]) delete values[k]; // lab values stay in Test Durations
    if (startFrom === "high" || startFrom === "low") values.start_from = startFrom;
    out.quote_values = JSON.stringify(values);
  }
  if ("hours_override" in body) {
    const h = num(body.hours_override);
    if (body.hours_override !== "" && body.hours_override != null && (h == null || h < 0 || h > 10000)) throw fail(400, "Hours must be a number from 0");
    out.hours_override = h;
    out.hours_reason = h == null ? null : String(body.hours_reason || "").trim().slice(0, 255) || null;
    if (h != null && !out.hours_reason) throw fail(400, "Say why the hours are entered by hand (e.g. confirmed with the customer)");
  }
  if ("quote_qty" in body) {
    const q = num(body.quote_qty);
    if (body.quote_qty !== "" && body.quote_qty != null && (q == null || q <= 0)) throw fail(400, "Quantity must be more than 0");
    out.quote_qty = q;
  }
  if ("excluded" in body) out.quote_excluded = body.excluded ? 1 : 0;
  if ("nabl_status" in body) {
    // "" = use the suggestion again
    const s = body.nabl_status || null;
    if (s && !["nabl", "non_nabl"].includes(s)) throw fail(400, "NABL status must be NABL or Non-NABL");
    out.nabl_status = s;
    out.nabl_note = s ? String(body.nabl_note || "").trim().slice(0, 255) || null : null;
  }
  return out;
}

// The line as it would be with these changes (not saved)
async function previewLine(requestId, testId, body) {
  const t = await loadTest(requestId, testId);
  return computeLine({ ...t, ...(await editedFields(body)), values_source: "person" }, await context([requestId]));
}

const CHANGE_LABELS = { test_type_id: "test type", quote_values: "values", hours_override: "hours", quote_qty: "quantity", quote_excluded: "left out of the quote", nabl_status: "NABL" };

/**
 * Save a person's changes to a line; the draft quote (if any) is prepared again.
 * body: {test_type_id?, values?, hours_override?, hours_reason?, quote_qty?, excluded?}
 */
async function updateLine(requestId, testId, body, by) {
  const t = await loadTest(requestId, testId);
  const fields = await editedFields(body);
  if (!("quote_values" in fields) && t.values_source !== "person") {
    // Checked by a person from now on: keep the values that were shown
    const line = await computeLine(t, await context([requestId]));
    fields.quote_values = JSON.stringify(line.values);
    if (!("test_type_id" in fields)) fields.test_type_id = line.test_type_id;
  }
  await query("UPDATE feasibility_request_tests SET ? WHERE id = ?", [{ ...fields, values_source: "person", values_by: by, values_at: new Date() }, t.id]);
  const changed = Object.keys(fields)
    .filter((k) => CHANGE_LABELS[k])
    .map((k) =>
      k === "quote_excluded"
        ? fields[k] ? "left out of the quote" : "quoted again"
        : k === "hours_override" && fields[k] != null
          ? `hours ${fields[k]} (${fields.hours_reason})`
          : k === "nabl_status"
            ? fields[k] ? `${fields[k] === "nabl" ? "NABL" : "Non-NABL"}${fields.nabl_note ? ` (${fields.nabl_note})` : ""}` : "NABL as suggested"
            : CHANGE_LABELS[k],
    );
  const workflow = require("./workflow");
  await workflow.logEvent(requestId, "test_edited", { userId: by, note: `${t.test_name}: ${changed.join(", ") || "checked"}` });
  if ("test_type_id" in fields) await workflow.refreshDepartments(requestId);
  await rebuildDraft(requestId, by);
  return linesFor(requestId);
}

/**
 * Accept a value the system suggested (ramp rate, axes, batches). The suggestion is
 * worked out again here, so only what Lab Bee really suggests can be accepted; the
 * quotation says that it was assumed.
 */
async function acceptSuggestion(requestId, testId, key, by) {
  const t = await loadTest(requestId, testId);
  const line = await computeLine(t, await context([requestId]));
  const s = line.feasibility.suggestions.find((x) => x.key === key);
  if (!s) throw fail(409, "This suggestion has changed. Look at the test again.");
  const accepted = Object.fromEntries(line.accepted.map((a) => [a.key, parsed(t.accepted_values)[a.key]]));
  // The chamber time the customer asked for: hours, not a test value, and nothing assumed
  const isHours = key === "hours";
  await query("UPDATE feasibility_request_tests SET ? WHERE id = ?", [
    {
      test_type_id: line.test_type_id,
      quote_values: JSON.stringify(isHours ? line.values : { ...line.values, [key]: s.value }),
      accepted_values: JSON.stringify(isHours ? accepted : { ...accepted, [key]: { value: s.value, why: s.why } }),
      ...(isHours ? { hours_override: s.value, hours_reason: s.why.slice(0, 255) } : {}),
      values_source: "person",
      values_by: by,
      values_at: new Date(),
    },
    t.id,
  ]);
  await require("./workflow").logEvent(requestId, "test_edited", { userId: by, note: `${t.test_name}: accepted ${s.text} (${s.why})` });
  await rebuildDraft(requestId, by);
  return linesFor(requestId);
}

/** The customer gave the accepted value after all: no longer stated as assumed */
async function confirmAccepted(requestId, testId, key, by) {
  const t = await loadTest(requestId, testId);
  const { [key]: was, ...rest } = parsed(t.accepted_values);
  if (!was) throw fail(409, "This value is not marked as assumed any more.");
  await query("UPDATE feasibility_request_tests SET accepted_values = ? WHERE id = ?", [JSON.stringify(rest), t.id]);
  await require("./workflow").logEvent(requestId, "test_edited", { userId: by, note: `${t.test_name}: the customer confirmed ${ACCEPTED_TEXT[key]?.(num(was.value)) || key}` });
  await rebuildDraft(requestId, by);
  return linesFor(requestId);
}

/** Split a line into separate tests: names[0] stays on the line, the others become new lines */
async function splitLine(requestId, testId, names, by) {
  const t = await loadTest(requestId, testId);
  const list = (names || []).map((n) => String(n || "").trim().slice(0, 500)).filter(Boolean);
  if (list.length < 2) throw fail(400, "Give at least two names");
  await query("UPDATE feasibility_request_tests SET test_name = ?, requested_as = ? WHERE id = ?", [list[0], t.requested_as || t.test_name, t.id]);
  for (const name of list.slice(1)) await insertPart(t, name);
  await require("./workflow").logEvent(requestId, "test_split", { userId: by, note: `${t.requested_as || t.test_name} → ${list.join(" + ")}` });
  await rebuildDraft(requestId, by);
  return linesFor(requestId);
}

/** Remove a line made by a split (the customer's own requests are left out of the quote instead) */
async function removeLine(requestId, testId, by) {
  const t = await loadTest(requestId, testId);
  if (!t.split_from) throw fail(400, "This is a test the customer asked for: tick \"Leave out of the quote\" instead");
  await query("DELETE FROM feasibility_request_tests WHERE id = ?", [t.id]);
  const rest = await query("SELECT id FROM feasibility_request_tests WHERE request_id = ? AND (id = ? OR split_from = ?)", [requestId, t.split_from, t.split_from]);
  if (rest.length === 1) await query("UPDATE feasibility_request_tests SET test_name = requested_as, requested_as = NULL WHERE id = ?", [t.split_from]);
  await require("./workflow").logEvent(requestId, "test_removed", { userId: by, note: t.test_name });
  await rebuildDraft(requestId, by);
  return linesFor(requestId);
}

// Keep an existing draft quote in step with the lines (no AI; the quotation saved from it is not changed)
async function rebuildDraft(requestId, by) {
  const [d] = await query("SELECT status FROM rfq_quote_drafts WHERE request_id = ?", [requestId]);
  if (!d) return;
  const { buildDraft } = require("./draftQuote");
  await buildDraft(requestId, { by, useAi: false }).catch((err) => console.error("[draft-quote] rebuild failed:", err.message));
}

// Line as it goes on the quotation (Quote/Quotation.js table rows)
const toQuoteLine = (l) => ({
  test_id: l.test_id,
  requested: l.requested,
  name: l.name,
  standard: l.standard,
  test_type_code: l.test_type_code,
  price_code: l.price_code,
  // Non-NABL tests and values we assumed are stated on the quotation
  testDescription: `${l.price_name || l.name}${l.nabl?.status === "non_nabl" ? " (Non-NABL)" : ""}${
    l.accepted?.length ? ` (assumed: ${l.accepted.map((a) => a.text).join(", ")})` : ""
  }`,
  nabl: l.nabl?.status || null,
  sacNo: SAC_NO,
  duration: l.qty ?? "",
  unit: l.unit,
  perUnitCharge: l.rate ?? "",
  amount: l.amount ?? "",
  params: l.values,
  hours_working: l.working ? { ...l.working, hours_override: l.hours_override, hours_reason: l.hours_reason } : null,
  problems: l.problems,
});

// What the editor needs besides the lines: test types and the value fields per method
async function editorMeta() {
  const [types, prices] = await Promise.all([loadTypes(), loadPrices()]);
  const per = new Map(prices.map((p) => [p.test_type_id, p.charged_per]));
  const rules = await query("SELECT test_type_id, method FROM test_duration_rules WHERE standard = '' AND is_active = 1");
  const methodOf = new Map(rules.map((r) => [r.test_type_id, r.method]));
  return {
    types: types.map((t) => ({ id: t.id, code: t.code, name: t.name, department: t.department, charged_per: per.get(t.id) || null, method: methodOf.get(t.id) || null })),
    methods: METHODS,
    params: Object.fromEntries(Object.entries(PARAMS).map(([m, list]) => [m, list.map(([key, label, unit, required, only]) => ({ key, label, unit, required: !!required, only }))])),
  };
}

module.exports = {
  readValues,
  isReading,
  acceptSuggestion,
  confirmAccepted,
  linesFor,
  linesForMany,
  previewLine,
  updateLine,
  splitLine,
  removeLine,
  toQuoteLine,
  editorMeta,
  departmentOf,
  aiAllowedFor,
};
