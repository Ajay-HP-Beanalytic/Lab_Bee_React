/**
 * The test data page printed before the graph images of thermal tests (Thermal cycling, Thermal
 * Shock, Humidity, Burn-In, High Temp, Low Temp...), one per batch in a batch report, as in the
 * lab's reports:
 *
 *   TEST REPORT
 *   [ TEST DESCRIPTION ]        (yellow bar)
 *   TEST TYPE        | High Temperature (Burn-In) Test
 *   TEST START DATE  | 03-11-2026 | TEST END DATE | 05-11-2026
 *   TEST START TIME  | 01:00 PM   | TEST END TIME | 01:25 PM
 *   TEST SEVERITY    | Temp: +57°C, Duration: 48 hrs ...
 *   [ UNITS UNDER TEST ]        (yellow bar)
 *   S. No. | Nomenclature | Qty | PART NUMBER | Serial NUMBER
 *
 * Calibri 11 pt (the units' column headings 10.5 pt bold).
 */

import { AlignmentType, BorderStyle, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import dayjs from "dayjs";

const SIZE = 22; // 11 pt
const LINE = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: LINE, insideVertical: LINE };
const MARGINS = { top: 40, bottom: 40, left: 100, right: 100 };

// Text width of an A4 page with the report's 960 twip side margins
const TEXT_WIDTH = { portrait: 11906 - 2 * 960, landscape: 16838 - 2 * 960 };
// The tables' column grid in twips, from the column percentages. Without it docx writes a grid of
// 100 twip columns and Word (or the PDF conversion) has to guess the widths: the columns sometimes
// came out squeezed or uneven.
const grid = (percents, landscape) =>
  percents.map((p) => Math.round(((landscape ? TEXT_WIDTH.landscape : TEXT_WIDTH.portrait) * p) / 100));

// Column widths (percent) of the lab's reports
const DESCRIPTION = [21, 22, 19, 38];
const UNITS = [10, 29, 11, 27, 23];

const run = (text, opts = {}) => new TextRun({ text: text ?? "", size: SIZE, font: "Calibri", color: "000000", ...opts });

const cell = (text, width, { bold = false, size = SIZE, colSpan = 1, align = AlignmentType.LEFT } = {}) =>
  new TableCell({
    width: { size: width, type: WidthType.PERCENTAGE },
    columnSpan: colSpan,
    verticalAlign: VerticalAlign.CENTER,
    margins: MARGINS,
    // one paragraph per line (e.g. a profile typed on several lines)
    children: String(text || "N/A")
      .split("\n")
      .map((line) => new Paragraph({ alignment: align, children: [run(line, { bold, size })] })),
  });

const table = (rows, percents, landscape) =>
  new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, columnWidths: grid(percents, landscape), borders: BORDERS, rows });

// TEST DESCRIPTION / UNITS UNDER TEST: a yellow bar the width of the tables
const yellowBar = (text, landscape) =>
  new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: grid([100], landscape),
    borders: BORDERS,
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 100, type: WidthType.PERCENTAGE },
            shading: { fill: "FFC000", type: ShadingType.CLEAR, color: "auto" },
            margins: MARGINS,
            children: [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [run(text, { bold: true })] })],
          }),
        ],
      }),
    ],
  });

const formatDate = (v) => (v && dayjs(v).isValid() ? dayjs(v).format("DD-MM-YYYY") : "N/A");
// 12-hour time with AM / PM, as in the lab's reports
const formatTime = (v) => (v && dayjs(v).isValid() ? dayjs(v).format("hh:mm A") : "N/A");

/**
 * What the data page prints, as text: from the test row and its units, or as edited in the
 * report builder (Graphs step, content.dataTables)
 * @returns {{ testType, startDate, endDate, startTime, endTime, severity, units: Array<{ nomenclature, qty, partNo, serialNo }> }}
 */
export const dataTableValues = (row, units) => {
  const t = row || {};
  return {
    testType: t.testName || "",
    startDate: formatDate(t.startDate),
    endDate: formatDate(t.endDate),
    startTime: formatTime(t.startDate),
    endTime: formatTime(t.endDate),
    severity: t.testProfile || "",
    units: (units || []).map((u) => ({
      nomenclature: u.nomenclature || "",
      qty: String(u.qty ?? "").trim() ? String(u.qty).padStart(2, "0") : "",
      partNo: u.partNo || "",
      serialNo: u.serialNo || "",
    })),
  };
};

/**
 * The data page's tables
 * @param {object} v - dataTableValues()
 * @param {{ landscape?: boolean }} [options] - the page it is printed on
 */
export const createDataTablePage = (v, { landscape = false } = {}) => {
  const [a, b, c, d] = DESCRIPTION;

  const description = table(
    [
      new TableRow({ cantSplit: true, children: [cell("TEST TYPE", a), cell(v.testType, b + c + d, { colSpan: 3 })] }),
      new TableRow({
        cantSplit: true,
        children: [cell("TEST START DATE", a), cell(v.startDate, b), cell("TEST END DATE", c), cell(v.endDate, d)],
      }),
      new TableRow({
        cantSplit: true,
        children: [cell("TEST START TIME", a), cell(v.startTime, b), cell("TEST END TIME", c), cell(v.endTime, d)],
      }),
      new TableRow({ cantSplit: true, children: [cell("TEST SEVERITY", a), cell(v.severity, b + c + d, { colSpan: 3 })] }),
    ],
    DESCRIPTION,
    landscape
  );

  const head = { bold: true, size: 21 };
  const unitsTable = table(
    [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: ["S. No.", "Nomenclature", "Qty", "PART NUMBER", "Serial NUMBER"].map((h, i) => cell(h, UNITS[i], head)),
      }),
      ...(v.units || []).map(
        (u, i) =>
          new TableRow({
            cantSplit: true,
            children: [cell(`${i + 1}.`, UNITS[0]), cell(u.nomenclature, UNITS[1]), cell(u.qty, UNITS[2]), cell(u.partNo, UNITS[3]), cell(u.serialNo, UNITS[4])],
          })
      ),
    ],
    UNITS,
    landscape
  );

  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { after: 160 }, children: [run("TEST REPORT", { bold: true, size: 32 })] }),
    yellowBar("TEST DESCRIPTION", landscape),
    description,
    new Paragraph({ keepNext: true, children: [] }),
    yellowBar("UNITS UNDER TEST", landscape),
    unitsTable,
    new Paragraph({ children: [] }),
  ];
};

/**
 * @param {Object} comprehensiveData - currentTestRow: the test (row) of this data page;
 *   currentTestEutRows: its units under test
 * @param {{ landscape?: boolean }} [options] - the page it is printed on
 */
export const createTestGraphTable = (comprehensiveData, options = {}) =>
  createDataTablePage(dataTableValues(comprehensiveData.currentTestRow, comprehensiveData.currentTestEutRows), options);
