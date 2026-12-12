/**
 * Table 03: EUT/DUT numbers and respective details for the tests conducted, and the notes
 * under it. The columns depend on the family of the test (see reportLayouts.js): IP-type
 * tests show the medium and total duration, thermal / other tests the test profile.
 *
 * @param {Object} comprehensiveData - Complete jobcard data
 * @param {Object} reportConfig - Report configuration (content: family, rows, notes)
 * @returns {Array} Array containing the table and notes
 */

import { AlignmentType, TableRow } from "docx";
import {
  createHeaderCell,
  createCenteredDataCell,
  createBoldMarkedCell,
  createRichCell,
  createCaptionParagraph,
  createDataTable,
  createTableHeadingParagraph,
  pageBreakParagraph,
  tableNumbering,
} from "./Report_Functions/docxHelpers";
import { COLUMN_TEXT, FAMILIES, customTablesOf, defaultContent, firstColumnOf, pageBreaksOf, table3Of } from "./reportLayouts";

// Column widths (percent) for each column kind
const WIDTH = { eutSerial: 13, test: 17, chamber: 27, profile: 20, medium: 12, duration: 11, observation: 17 };

export const createTestDetailsInfoTable = (comprehensiveData, reportConfig) => {
  const content = reportConfig?.content || defaultContent(comprehensiveData?.reportTests || [], comprehensiveData?.currentTest_testCategory);
  const family = FAMILIES[content.family] || FAMILIES.general;
  const columns = family.columns;
  const tableNo = reportConfig?.tableNo || tableNumbering();

  // The chambers each test ran in (matched to its job card row, or by the id typed there)
  const chambers = (reportConfig?.chambers || []).filter((c) => c.chamberMake);
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const tests = comprehensiveData?.reportTests || [];
  const chambersOf = (row) => {
    const test = tests.find((t) => t.id && t.id === row.testId) || tests.find((t) => t.testName === row.test) || {};
    const typed = norm(test.testChamber);
    const byRow = chambers.filter((c) => test.id && (c.forTests || []).includes(test.id));
    const own = byRow.length ? byRow : chambers.filter((c) => c.chamberId && typed && typed.includes(norm(c.chamberId)));
    return (own.length ? own : chambers).map((c) => c.chamberMake).join(" & ");
  };

  // widths scaled to 100 after the S. No. column
  const total = columns.reduce((sum, c) => sum + WIDTH[c], 0);
  const widthOf = (c) => Math.round((WIDTH[c] / total) * 92);

  // the first column: S. No. (1., 2. ...) or the batch (Batch-01, Batch-02 ...)
  const byBatch = firstColumnOf(content) === "batch";
  const headerRow = new TableRow({
    tableHeader: true,
    children: [createHeaderCell(byBatch ? "Batch’s" : "S. No.", { width: 8 }), ...columns.map((c) => createHeaderCell(COLUMN_TEXT[c], { width: widthOf(c) }))],
  });
  // the last row stays on the page of the note under the table (else the note can be left alone
  // on a page of its own before Appendix A)
  const rows3 = content.rows || [];
  const withNote = !!String(content.notes || "").trim();
  const dataRows = rows3.map((row, index) => {
    const keepNext = withNote && index === rows3.length - 1;
    return new TableRow({
      children: [
        createCenteredDataCell(byBatch ? `Batch-${String(index + 1).padStart(2, "0")}` : `${index + 1}.`, { width: 8, keepNext }),
        ...columns.map((c) =>
          c === "observation"
            ? createRichCell(row[c] || "", { width: widthOf(c), keepNext }) // bold / italic / underline / lists as typed
            : createCenteredDataCell(c === "chamber" ? row.chamber || chambersOf(row) : row[c] || "", { width: widthOf(c), keepNext })
        ),
      ],
    });
  });

  const notes = String(content.notes || "")
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);

  // The report's own tables (Table 04, 05 ...; salt fog: observation per item), those with rows
  const mainTitle = tableNo("EUT/DUT numbers and respective details for test conducted");
  const table3 = [];
  for (const t3 of customTablesOf(content).map(table3Of).filter(Boolean)) {
    const n = Math.max(t3.headers.length, ...t3.rows.map((r) => r.length));
    const w = Math.floor((t3.serial ? 92 : 100) / n);
    const no = (k) => (t3.serial ? [k === null ? createHeaderCell("S. No.", { width: 8 }) : createCenteredDataCell(`${k + 1}.`, { width: 8 })] : []);
    table3.push(
      createTableHeadingParagraph(tableNo(t3.title)),
      createDataTable([
        new TableRow({
          tableHeader: true,
          children: [...no(null), ...Array.from({ length: n }, (_, i) => createHeaderCell(t3.headers[i] || "", { width: w }))],
        }),
        ...t3.rows.map(
          (r, k) =>
            new TableRow({
              children: [...no(k), ...Array.from({ length: n }, (_, i) => createBoldMarkedCell(r[i] || "", { width: w }))],
            })
        ),
      ])
    );
  }

  return [
    createTableHeadingParagraph(mainTitle),
    createDataTable([headerRow, ...dataRows]),
    ...notes.map((t) => createCaptionParagraph(t, { alignment: AlignmentType.LEFT })),
    ...table3,
    // photos / graphs on a new page, unless switched off in the builder (Photos step > Pages)
    ...(pageBreaksOf(content).afterTables ? [pageBreakParagraph()] : []),
  ];
};
