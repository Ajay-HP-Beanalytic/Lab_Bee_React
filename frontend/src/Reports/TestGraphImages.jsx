/**
 * Graphs and test documents of a report (Logo & Graphs step of the builder), kept on the server:
 * each is an image or a Word file (e.g. the vibration controller's report), portrait or
 * landscape, printed after the photos of its group or at the end of the report.
 * A Word file goes in exactly as it is (see embeddedDocuments.js), each one on its own page(s);
 * a run of graph images starts on a new page too.
 *
 * Batches (one report for several rows of a test, or ESS thermal cycling batches): each batch's
 * graphs print right after its photos, each run with the test data page of its own test row.
 */

import { AlignmentType, ImageRun, Paragraph, TextRun } from "docx";
import { createCaptionParagraph, fitInBox } from "./Report_Functions/docxHelpers";
import { createDataTablePage, dataTableValues } from "./TestGraphTable";
import { FAMILIES, batchOfGroup, countSerials, dataPageModeOf, familyOf, reportBatches } from "./reportLayouts";
import { documentMarker, isDocxDataUrl } from "./Report_Functions/embeddedDocuments";

const BOX = { portrait: { w: 640, h: 460 }, landscape: { w: 940, h: 470 } };
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const serialsOf = (text) =>
  String(text || "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);

// "GRAPHICAL REPRESENTATION OF TEST" and the files' headings: 11 pt bold, underlined, centred
const heading = (text) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    keepNext: true,
    spacing: { before: 240, after: 120 },
    children: [new TextRun({ text, bold: true, underline: {}, size: 22, font: "Calibri", color: "000000" })],
  });

export const isDocumentFile = (p) => !/^image\//.test(p.mime || "image/");

/**
 * Where the test data pages' values come from (the test rows, the builder's Table 03 and EUTs)
 * @param {object[]} batches - the report's batches (reportBatches) whose rows are in the report
 */
const dataPageRows = (comprehensiveData, content, batches) => {
  const tests = comprehensiveData?.reportTestRows || [];
  const isEss = content?.family === "ess";
  // TEST SEVERITY/PROFILE: the profile written in the builder's Table 03 row of this test,
  // else (a report of one test) any profile written there, else the job card's profile / standard
  const builderRows = content?.rows || [];
  const filled = (r) => String(r?.profile || "").trim();
  const withProfile = (t) => {
    const r =
      builderRows.find((x) => x.testId && t?.id && String(x.testId) === String(t.id) && filled(x)) ||
      (tests.length <= 1 ? builderRows.find(filled) : null);
    return { ...(t || {}), testProfile: filled(r) || t?.testProfile || t?.standard || "" };
  };
  // UNITS UNDER TEST of a batch: its serial numbers (Table 03's EUT serial of the batch, else the
  // job card row's) -> the units with those serial numbers; else the report's one kind of unit
  // with the batch's serial numbers and their count ("082 to 088 & 090 to 092" -> 10)
  const unitsOf = (row) => {
    const units = comprehensiveData?.currentTestEutRows || [];
    const typed = String(builderRows.find((x) => x.testId && String(x.testId) === String(row?.id))?.eutSerial || "").trim();
    const serial = typed && !/^refer/i.test(typed) ? typed : String(row?.eutSerialNo || "").trim();
    if (!serial) return units;
    const wanted = serialsOf(serial);
    const mine = units.filter((u) => serialsOf(u.serialNo).some((x) => wanted.includes(x)));
    // a unit row of the job card that has more serial numbers than this batch (001, 002, 003):
    // only the batch's own ones (001) and their count
    if (mine.length)
      return mine.map((u) => {
        const own = serialsOf(u.serialNo).filter((x) => wanted.includes(x));
        return own.length < serialsOf(u.serialNo).length ? { ...u, serialNo: own.join(", "), qty: String(own.length) } : u;
      });
    if (units.length === 1) return [{ ...units[0], serialNo: serial, qty: String(countSerials(serial)) }];
    return units;
  };
  // One table for all the batches: the first batch's start to the last batch's end, their profiles
  const allBatchesRow = () => {
    const rows = batches.map((b) => withProfile(tests.find((t) => String(t.id) === b.testId)));
    const unique = (key) => [...new Set(rows.map((r) => String(r[key] || "").trim()).filter(Boolean))].join(" / ");
    const time = (v) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).getTime() : null);
    const pick = (key, later) =>
      rows.map((r) => r[key]).filter((v) => time(v) != null).reduce((a, v) => (a == null || (later ? time(v) > time(a) : time(v) < time(a)) ? v : a), null);
    return {
      testName: unique("testName"),
      startDate: pick("startDate", false),
      endDate: pick("endDate", true),
      testProfile: unique("testProfile"),
    };
  };
  // of the sub-test these graphs belong to (ESS), else of the report's test
  const mainRow = (group) =>
    withProfile(
      tests.find((t) => group && norm(t.testName) === norm(group)) ||
        (isEss ? tests.find((t) => familyOf("", t.testName) === "thermal") : null) ||
        comprehensiveData?.currentTestRow ||
        {}
    );
  return { withProfile, unitsOf, allBatchesRow, mainRow };
};

/**
 * The test data tables the report can print before its graphs, with what they print unless
 * edited in the builder (content.dataTables[key]): a batch's (key: its test row id), one for all
 * the batches ("all"), or the report's ("main"). Empty when the layout has no data page.
 * @returns {Array<{ key: string, title: string, values: object }>}
 */
export const dataTablesOf = (comprehensiveData, content) => {
  const family = FAMILIES[content?.family];
  const mode = family?.dataPage ? dataPageModeOf(content) : "none";
  if (mode === "none") return [];
  const tests = comprehensiveData?.reportTestRows || [];
  const batches = reportBatches(content).filter((b) => tests.some((t) => String(t.id) === b.testId));
  const { withProfile, unitsOf, allBatchesRow, mainRow } = dataPageRows(comprehensiveData, content, batches);
  const units = comprehensiveData?.currentTestEutRows;
  if (batches.length && mode === "once") return [{ key: "all", title: "All batches", values: dataTableValues(allBatchesRow(), units) }];
  if (batches.length)
    return batches.map((b) => {
      const row = tests.find((t) => String(t.id) === b.testId);
      return { key: b.testId, title: b.label, values: dataTableValues(withProfile(row), unitsOf(row)) };
    });
  return [{ key: "main", title: "Test data table", values: dataTableValues(mainRow(null), units) }];
};

/**
 * @param {string[]} [embeds] - collects the Word files to put in (their markers are numbered by it)
 * @returns {Promise<Array<{ group: string|null, landscape: boolean, newPage: boolean, children: Array }>>}
 *   one per file, in the order set in the builder (the batches' files after the others' places)
 */
export const graphBlocks = async (comprehensiveData, reportConfig, embeds = []) => {
  const content = reportConfig?.content || {};
  const tests = comprehensiveData?.reportTestRows || [];
  // the batches whose test row is in this report
  const batches = reportBatches(content).filter((b) => tests.some((t) => String(t.id) === b.testId));
  const batchIndex = (f) => {
    const id = batchOfGroup(f.group);
    return id == null ? -1 : batches.findIndex((b) => b.testId === id);
  };
  // the batches' files together, in batch order (each keeps its own order), then the others
  const all = (reportConfig?.photos || []).filter((p) => p.phase === "graph" && p.dataUrl);
  const batchFiles = all.filter((f) => batchIndex(f) >= 0).sort((a, b) => batchIndex(a) - batchIndex(b));
  const files = [...batchFiles, ...all.filter((f) => batchIndex(f) < 0)];

  const family = FAMILIES[content.family];
  const noteLines = String(content.graphNote || "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  const isEss = content.family === "ess";
  // ESS: the test data page and the temperature note belong to the thermal sub-test only
  const thermalPart = (group) => !isEss || familyOf("", group || "") === "thermal";
  const mode = family?.dataPage ? dataPageModeOf(content) : "none";
  const dataPagesDone = new Set(); // "main", or a batch's test row id
  const { withProfile, unitsOf, allBatchesRow, mainRow } = dataPageRows(comprehensiveData, content, batches);
  // a table edited in the builder (Graphs step) is printed as edited
  const edited = (key) => content.dataTables?.[key] || null;
  const blocks = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const batchId = batchIndex(f) >= 0 ? batchOfGroup(f.group) : null;
    // a batch's files print right after its photos (the same group), else at the end
    const group = (f.group || "").trim() || null;
    const landscape = f.layout === "landscape";
    const children = [];
    let newPage = true;
    if (isDocumentFile(f)) {
      if (f.caption) children.push(heading(f.caption.toUpperCase()));
      if (isDocxDataUrl(f.dataUrl)) {
        children.push(documentMarker(embeds.length, f.name));
        embeds.push(f.dataUrl);
      } else {
        children.push(
          createCaptionParagraph(`The document "${f.name || ""}" could not be read. Open it in Word, save it as .docx and upload it again.`, {
            color: "FF0000",
          })
        );
      }
    } else {
      const previous = files[i - 1];
      const startsRun = !previous || isDocumentFile(previous) || (previous.group || "").trim() !== (f.group || "").trim();
      newPage = startsRun;
      if (startsRun) {
        const key = batchId || "main";
        const wanted = mode === "each" ? !dataPagesDone.has(key) : mode === "once" ? dataPagesDone.size === 0 : false;
        // a batch report: "each" - a batch's own table before its graphs (none before other files);
        // "once" - one table of all the batches before the first graph
        const page =
          !wanted || !(batchId || thermalPart(group))
            ? null
            : batches.length && mode === "once"
              ? { key: "all", row: allBatchesRow(), units: comprehensiveData?.currentTestEutRows }
              : batchId
                ? (() => {
                    const row = tests.find((t) => String(t.id) === batchId);
                    return { key: batchId, row: withProfile(row), units: unitsOf(row) };
                  })()
                : batches.length
                  ? null
                  : { key: "main", row: mainRow(group), units: comprehensiveData?.currentTestEutRows };
        if (page) {
          children.push(...createDataTablePage(edited(page.key) || dataTableValues(page.row, page.units), { landscape }));
          dataPagesDone.add(key);
        }
        children.push(heading(f.caption ? f.caption.toUpperCase() : "GRAPHICAL REPRESENTATION OF TEST"));
      } else if (f.caption) {
        children.push(heading(f.caption.toUpperCase()));
      }
      const box = BOX[landscape ? "landscape" : "portrait"];
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 100, after: 100 },
          children: [new ImageRun({ data: f.dataUrl, transformation: fitInBox({ width: f.width, height: f.height }, box.w, box.h) })],
        })
      );
      const next = files[i + 1];
      const endsRun = !next || isDocumentFile(next) || (next.group || "").trim() !== (f.group || "").trim();
      if (endsRun && (batchId || thermalPart(group))) {
        // e.g. "NOTE: In the above graph X-axis indicates Date & Time (Hour) and Y-axis ..."
        for (const line of noteLines) children.push(createCaptionParagraph(line, { alignment: "left" }));
      }
    }
    blocks.push({ group, landscape, newPage, document: isDocumentFile(f), children });
  }
  return blocks;
};
