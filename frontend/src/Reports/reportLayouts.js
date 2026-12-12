// How a TS1 report is laid out for each family of tests, following the lab's own reports
// (frontend/src/templates/Sample TS1 Testing Reports):
//   first page -> general info -> "It is certified..." chambers (+ test specifications)
//   -> Table 02 EUT/DUT -> Table 03 tests conducted (columns per family) -> notes -> Table 04
//   -> Appendix A photos (sample wise, or all before / setup / during / after)
//   -> test data page + graph (thermal) or controller printouts (vibration, on landscape pages;
//   ESS: pre-vibration photos + printouts, thermal cycling photos + test data + graph,
//   post-vibration photos + printouts) -> disclaimer -> end.

/** "Thermal Cycling Test" -> "THERMAL CYCLING" (the report adds "TEST REPORT" / "TEST PHOTOS") */
export const testTitle = (name) =>
  String(name || "")
    .trim()
    .replace(/\s+tests?$/i, "")
    .toUpperCase();

export const COLUMN_TEXT = {
  eutSerial: "EUT Serial No.",
  test: "Test",
  chamber: "Chamber/Make/Equipment SL no.",
  profile: "Test Profile",
  medium: "Medium Used",
  duration: "Total Duration",
  observation: "After Test Observation",
};

const NOTE_REPRESENTATIVE =
  "Note: All samples tested as per customer test profile and samples handed over to the representative of customer. Reports and Photos are in Appendix A.";
const NOTE_IP = "Note: All samples tested as per customer test profile and after test samples handed over to the customer.\nDetails and Photos are in Appendix A.";
const NOTE_FUNCTIONAL =
  "Note: All samples tested as per customer test profile and samples handed over to the customer for functional check.\nReports and Photos are in Appendix A.";
const GRAPH_TEMP = "NOTE: In the above graph X-axis indicates Date & Time (Hour) and Y-axis indicates Temperature (°C).";

export const FAMILIES = {
  ip: {
    label: "IP / Dust / Water / Rain",
    columns: ["eutSerial", "test", "chamber", "medium", "duration", "observation"],
    notes: NOTE_IP,
    observation: "No Ingress Observed",
    graph: false,
    graphNote: "",
    specs: true,
    photoMode: "sample",
  },
  thermal: {
    label: "Thermal / Climatic (graph)",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    dataPage: true,
    graphNote: GRAPH_TEMP,
    specs: false,
    photoMode: "phase",
  },
  vibration: {
    label: "Vibration / Shock / Bump",
    landscapeGraphs: true,
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_FUNCTIONAL,
    observation: "No Physical Damage Observed",
    graph: true,
    graphNote: "",
    specs: false,
    photoMode: "sample",
  },
  ess: {
    label: "ESS (Vibration + Thermal Cycling)",
    title: "ENVIRONMENTAL STRESS SCREENING",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    dataPage: true,
    graphNote: GRAPH_TEMP,
    specs: false,
    photoMode: "sample",
    photoGroups: "test", // per sub-test: its photos, then its printouts (usually landscape)
    landscapeGraphs: true,
    table3: { title: "Table 04: Random Vibration", headers: "Batch | Qty | Serial Number", rows: "" },
  },
  saltfog: {
    label: "Salt Fog",
    columns: ["eutSerial", "test", "chamber", "duration", "observation"],
    notes: "Note: All samples tested as per customer test profile and samples handed over to the customer for functional test. Images and details included in Appendix-A.",
    observation: "Refer Table-04",
    graph: false,
    graphNote: "",
    specs: true,
    photoMode: "sample",
    table3: { title: "Table 04: After Test Observation details", headers: "Nomenclature | After Test Observation", rows: "" },
  },
  mechanical: {
    label: "Drop / Toppling",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_FUNCTIONAL,
    observation: "No Physical Damage Observed.",
    graph: false,
    graphNote: "",
    specs: false,
    photoMode: "sample",
  },
  general: {
    label: "Other tests",
    columns: ["eutSerial", "test", "chamber", "profile", "observation"],
    notes: NOTE_REPRESENTATIVE,
    observation: "No Physical Damage Observed",
    graph: true,
    graphNote: "",
    specs: false,
    photoMode: "phase",
  },
};

/** How the photos are arranged: "sample" (each sample: before, setup, during, after) or "phase" */
export const photoModeOf = (content) =>
  content?.photoMode || (reportBatches(content).length ? "sample" : FAMILIES[content?.family]?.photoMode || "phase");

/**
 * Batches: a report of several rows of the same test (one report for test batches), or the
 * thermal cycling rows of an ESS report. Each batch (a Table 03 row with its job card test row)
 * is a photo group and a graph group of its own, "@test:<test row id>": in the report its photos
 * ("TEST SETUP PHOTOS / BATCH-01"), its test data page and its graphs print together.
 */
const BATCH_GROUP = "@test:";
export const batchGroup = (testId) => `${BATCH_GROUP}${testId}`;
/** The test row id of a batch group, else null */
export const batchOfGroup = (group) => {
  const g = String(group || "").trim();
  return g.startsWith(BATCH_GROUP) ? g.slice(BATCH_GROUP.length) : null;
};
/** The batches of a report, in Table 03 order: [{ testId, group, title, label }]; fewer than two -> [] */
export const reportBatches = (content) => {
  const ess = content?.family === "ess";
  const seen = new Set();
  const rows = (content?.rows || []).filter(
    (r) => r.testId && (!ess || familyOf("", r.test) === "thermal") && !seen.has(String(r.testId)) && seen.add(String(r.testId))
  );
  if (rows.length < 2) return [];
  return rows.map((r, i) => {
    const testId = String(r.testId);
    const no = String(i + 1).padStart(2, "0");
    const title = String(content?.batchTitles?.[testId] || "").trim() || `BATCH-${no}`;
    const serial = String(r.eutSerial || "").trim();
    return { testId, group: batchGroup(testId), title, label: `${title}: ${(r.test || "").trim() || "Test"}${serial ? ` (${serial})` : ""}` };
  });
};
/** How a photo / graph group is shown and printed: a batch by its title, else as it is */
export const groupTitle = (content, group) => {
  const id = batchOfGroup(group);
  if (id == null) return group;
  return reportBatches(content).find((b) => b.testId === id)?.title || "BATCH";
};

/**
 * The test data page (TEST DESCRIPTION + UNITS UNDER TEST) before the graphs:
 * "each" - before each batch's graphs (once in a report of one test, or ESS), "once" - only before
 * the first graph, "none" - not printed
 */
export const DATA_PAGE_MODES = [
  ["each", "Before each batch's graphs"],
  ["once", "Once, before the first graph"],
  ["none", "Not printed"],
];
export const dataPageModeOf = (content) => (DATA_PAGE_MODES.some(([k]) => k === content?.graphDataPage) ? content.graphDataPage : "each");

/**
 * Where new pages start (Photos step > Pages). All on by default, as in the lab's reports; off,
 * what follows goes on straight after, on the same page when it fits.
 */
export const PAGE_BREAKS = [
  ["afterTables", "New page after Table 03", "Photos (Appendix A), or the graphs, start on a new page"],
  ["stages", "New page for each batch / test stage", "Each batch's or ESS stage's photos start on a new page"],
  ["graphs", "New page before the graphs", "A run of graph images starts on a new page (a landscape graph or a Word file always does)"],
];
export const pageBreaksOf = (content) => ({ afterTables: true, stages: true, graphs: true, ...(content?.pageBreaks || {}) });

/** Where a report's photos can go, in print order */
export const PHOTO_PLACES = [
  ["before", "Before test"],
  ["setup", "Test setup"],
  ["axis_x", "X-axis"],
  ["axis_y", "Y-axis"],
  ["axis_z", "Z-axis"],
  ["during", "During test"],
  ["after", "After test"],
];
const AXES = ["axis_x", "axis_y", "axis_z"];

// "group" is a sample or an ESS stage; null when all the photos are together
// (an ESS batch is a thermal cycling batch)
const isThermalStage = (group) => batchOfGroup(group) != null || familyOf("", group || "") === "thermal";
const hasAxes = (content, group) => content?.family === "vibration" || (content?.family === "ess" && !isThermalStage(group));

/** The places that can be chosen: vibration has the axes too */
export const placesOffered = (content, group) => PHOTO_PLACES.filter(([k]) => hasAxes(content, group) || !AXES.includes(k));

/** The places in use: chosen in the builder, else the usual ones (a place with photos always stays) */
export const placesShown = (content, group, photos = []) => {
  const saved = content?.photoPlaces?.[group ?? "*"];
  const usual = batchOfGroup(group) != null && (content?.family === "ess" || FAMILIES[content?.family]?.dataPage)
    ? ["setup"] // a thermal batch: its TEST SETUP PHOTOS
    : content?.family === "ess" && group
      ? isThermalStage(group)
        ? ["setup"]
        : AXES
      : placesOffered(content, group).map(([k]) => k);
  const chosen = saved || usual;
  return PHOTO_PLACES.filter(([k]) => chosen.includes(k) || photos.some((p) => p.phase === k && (group === null || (p.group || "").trim() === group)));
};

// ESS: vibration, thermal cycling, vibration again; each stage has its photos, then its graphs
const essStages = (content) => {
  const names = (content?.rows || []).map((r) => (r.test || "").trim());
  const vibration = testTitle(names.find((n) => familyOf("", n) === "vibration")).replace(/^(PRE|POST)[-\s]*/, "") || "RANDOM VIBRATION";
  const thermal = testTitle(names.find((n) => familyOf("", n) === "thermal")) || "THERMAL CYCLING";
  const batches = reportBatches(content);
  return [`PRE-${vibration} TEST SETUP`, ...(batches.length ? batches.map((b) => b.group) : [`${thermal} TEST SETUP`]), `POST-${vibration} TEST SETUP`];
};

/** The samples / batches (or ESS stages) photos start with */
export const defaultSamples = (content) => {
  if (FAMILIES[content?.family]?.photoGroups === "test") return essStages(content);
  const batches = reportBatches(content);
  if (batches.length) return batches.map((b) => b.group);
  const serials = (content?.euts || []).flatMap((e) => String(e.serialNo || "").split(/[,;]/)).map((s) => s.trim()).filter(Boolean);
  return [...new Set(serials)].map((s) => `Sample Serial Number: ${s}`);
};

/** The samples in print order: the report's list, plus any group a photo already has */
export const samplesOf = (content, photos = []) => {
  const saved = content?.photoSamples?.length ? content.photoSamples : defaultSamples(content);
  const extra = photos.filter((p) => p.phase !== "graph").map((p) => (p.group || "").trim()).filter(Boolean);
  // every batch has its place (a list saved before the report had batches gets them too); a
  // batch no longer in Table 03 stays only while it has photos
  const batches = reportBatches(content).map((b) => b.group);
  const base = saved.filter((s) => batchOfGroup(s) == null || batches.includes(s) || extra.includes(s));
  const missing = batches.filter((g) => !base.includes(g));
  // added before the post-vibration stage of an ESS report, else at the end
  const at = base.findIndex((s) => /^POST/i.test(s));
  const list = at >= 0 ? [...base.slice(0, at), ...missing, ...base.slice(at)] : [...base, ...missing];
  return [...new Set([...list, ...extra])];
};

/** Table 02 rows as the builder edits them */
export const eutRowsOf = (eutRows = []) =>
  eutRows.map((e) => ({
    nomenclature: e.nomenclature || "",
    qty: String(e.qty ?? ""),
    partNo: e.partNo || "",
    modelNo: e.modelNo || "",
    serialNo: e.serialNo || "",
  }));

/** The family of a test from its category / name */
export const familyOf = (category = "", name = "") => {
  const c = `${category} ${name}`.toLowerCase();
  if (/\bess\b|environmental stress/.test(c)) return "ess";
  if (/salt|fog/.test(c)) return "saltfog";
  if (/vibration|shock|bump/.test(c)) return "vibration";
  if (/drop|toppl/.test(c)) return "mechanical";
  if (/ip tests|\bip ?[0-6x][0-9x]\b|\bipx|ingress|dust|rain|immersion|water test|drip|jet/.test(c)) return "ip";
  if (/thermal|temperature|cold|damp heat|humidity|altitude|cath|tropical|mixed gas|chemical|fluid|dry heat|heat/.test(c)) return "thermal";
  return "general";
};

// IP code in a test name ("IP68", "IPX7", "IP6X")
const ipCodeOf = (text) => (String(text || "").toUpperCase().match(/\bIP ?([0-6X][0-9X])\b/) || [])[1];

/** Starting test specifications for a test, like the lab's reports */
export const specsFor = (testName = "") => {
  const t = testName.toLowerCase();
  const code = ipCodeOf(testName);
  if (/salt|fog/.test(t)) {
    return { title: "TEST SPECIFICATIONS", lines: "Salt solution: 5% ± 1%\nTemperature: 35°C ± 2°C\npH: 6.5 to 7.2\nDuration: " };
  }
  if (/dust/.test(t) || (code && code[0] !== "X" && code[1] === "X")) {
    return { title: `TEST SPECIFICATIONS (${code ? `IP${code}` : "IP6X"})`, lines: "Dust Type: Talcum powder\nDust Quantity: 02kg" };
  }
  if (/immersion|ipx7|ipx8/.test(t) || ["X7", "X8"].includes(code)) {
    return { title: `TEST SPECIFICATION (${code ? `IP${code}` : "IPX7"})`, lines: "Water Depth: 1meter\nImmersion Time: " };
  }
  if (/driving rain/.test(t)) return { title: "TEST PROCEDURE", lines: "Static Pressure: 200 kPa ± 15%\nDuration: " };
  if (/rain|drip|jet|water|ipx[1-6]/.test(t)) return { title: `TEST SPECIFICATION (${code ? `IP${code}` : "IPX5"})`, lines: "Nozzle: \nWater Flow Rate: \nDuration: " };
  return { title: "TEST SPECIFICATIONS", lines: "" };
};

const serialsText = (serials) => {
  const list = String(serials || "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 && list.length <= 3 ? list.join(", ") : "Refer Table-02";
};

/** Table 04 as {title, headers: [..], rows: [[..]]} from its text form ("a | b" per line) */
export const table3Of = (t) => {
  if (!t || !String(t.rows || "").trim()) return null;
  const split = (line) => line.split("|").map((x) => x.trim());
  return {
    title: t.title || "Table 04",
    headers: split(t.headers || ""),
    rows: String(t.rows)
      .split("\n")
      .filter((l) => l.trim())
      .map(split),
    serial: t.serial !== false, // the "S. No." first column
  };
};

/**
 * The report's own tables after Table 03, each { title, headers: "a | b", rows: "x | y" per line,
 * serial }: the list typed in the builder, else the family's starting table (Table 04).
 */
export const customTablesOf = (content) => (Array.isArray(content?.tables) ? content.tables : content?.table3 ? [content.table3] : []);

/** Table 03's first column: "sno" (1., 2. ...) or "batch" (Batch-01, Batch-02 ...; a batch report) */
export const firstColumnOf = (content) =>
  ["sno", "batch"].includes(content?.firstColumn) ? content.firstColumn : content?.family !== "ess" && reportBatches(content).length ? "batch" : "sno";

/**
 * How many units a serial number text counts: "082 to 088 & 090 to 092" -> 10, "089, 093" -> 2,
 * "SL-001" -> 1. Ranges are "a to b" / "a - b" of plain numbers (with the same prefix).
 */
export const countSerials = (text) =>
  String(text || "")
    .split(/,|;|&|\band\b|\n/i)
    .map((t) => t.trim())
    .filter(Boolean)
    .reduce((sum, t) => {
      const m = t.match(/^([^\d]*?)(\d+)\s*(?:to|-|–)\s*([^\d]*?)(\d+)$/i);
      if (m && (!m[3] || m[3] === m[1])) {
        const n = Number(m[4]) - Number(m[2]) + 1;
        if (n >= 1 && n <= 10000) return sum + n;
      }
      return sum + 1;
    }, 0);

/**
 * What the report's text starts with: family, title, Table 03 rows (one per test, editable),
 * notes, Table 04 and graph note.
 * @param {Array} reportTests - from prepareReportData (testName, eutSerialNo, standard, remarks, duration, testCategory)
 * @param {string} category - the main test's category
 * @param {Array} eutRows - the EUTs of the report (for Table 04 of salt fog)
 */
export const defaultContent = (reportTests = [], category = "", eutRows = []) => {
  const first = reportTests[0] || {};
  // Several test rows: batches of one kind of test keep its layout; different kinds together
  // (vibration + thermal cycling...) are an ESS report
  const families = new Set(reportTests.map((t) => familyOf(t.testCategory, t.testName)));
  const family =
    reportTests.length > 1 && families.size > 1 ? "ess" : familyOf(category || first.testCategory, first.testName);
  return fill({ family, rows: [] }, family, reportTests, eutRows);
};

function fill(content, family, reportTests = [], eutRows = []) {
  const f = FAMILIES[family] || FAMILIES.general;
  const first = reportTests[0] || {};
  return {
    ...content,
    family,
    title: content.title || f.title || testTitle(first.testName),
    notes: f.notes,
    graphNote: f.graphNote,
    euts: eutRowsOf(eutRows),
    table3: f.table3
      ? {
          ...f.table3,
          rows:
            family === "saltfog"
              ? eutRows.map((e) => `${e.nomenclature || ""} | No Corrosion Observed`).join("\n")
              : f.table3.rows,
        }
      : null,
    rows: reportTests.map((t) => ({
      testId: t.id || null,
      eutSerial: family === "saltfog" ? "Refer Table-02" : serialsText(t.eutSerialNo),
      test: t.testName || "",
      profile: t.testProfile || t.standard || "", // the Test details profile, else the standard
      medium: "",
      duration: t.duration || "",
      observation: t.remarks || f.observation,
      ...(f.specs ? { specs: specsFor(t.testName) } : {}),
    })),
  };
}

/** A content (saved from the last draft, or being edited) fitted to another family */
export const withFamily = (content, family) => {
  const f = FAMILIES[family] || FAMILIES.general;
  const old = FAMILIES[content.family] || FAMILIES.general;
  return {
    ...content,
    family,
    title: !content.title || content.title === old.title ? f.title || content.title : content.title,
    notes: !content.notes || content.notes === old.notes ? f.notes : content.notes,
    graphNote: !content.graphNote || content.graphNote === old.graphNote ? f.graphNote : content.graphNote,
    table3: content.table3 && String(content.table3.rows || "").trim() ? content.table3 : f.table3 ? { ...f.table3 } : content.table3 || null,
    rows: (content.rows || []).map((r) => ({
      ...r,
      observation: !r.observation || r.observation === old.observation ? f.observation : r.observation,
      ...(f.specs && !r.specs ? { specs: specsFor(r.test) } : {}),
    })),
  };
};
