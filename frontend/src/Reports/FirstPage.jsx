import dayjs from "dayjs";
import advancedFormat from "dayjs/plugin/advancedFormat";
import {
  AlignmentType,
  BorderStyle,
  ImageRun,
  OverlapType,
  Paragraph,
  RelativeHorizontalPosition,
  RelativeVerticalPosition,
  Table,
  TableAnchorType,
  TextRun,
  TableCell,
  TableLayoutType,
  TableRow,
  VerticalAlign,
  WidthType,
} from "docx";
import { testTitle } from "./reportLayouts";
import {
  createTextRun,
  createParagraph,
  createTableCell,
  createDataTable,
  fitInBox,
  imageSizeOfDataUrl,
} from "./Report_Functions/docxHelpers";

/**
 * Creates the first page content for the report
 * Returns an array of Paragraph objects
 *
 * @param {object} comprehensiveData - Complete job card data
 * @param {object} reportConfig - Report configuration
 * @returns {Array<Paragraph>} Array of Paragraph objects
 */
// Reports are made as drafts. The final is made on the server from the team's Word file
// (Backend/ts1/reportFinalize.js): it finds these white marker words and puts the
// signatures, names and designations there (the names below are only the draft's).
const marker = (word) => new TextRun({ text: word, color: "FFFFFF", size: 2, font: "Calibri" });

// First page sizes (half points): title 20 pt, "Submitted to" 14, company 18 (capitals),
// address 16, issue date 11, signatures 12 - all Calibri
// sizes (half points) and colours of the lab's reports
const SIZE = { title: 40, submittedTo: 28, company: 36, address: 32, issueDate: 22, signature: 24 };
const COMPANY_COLOR = "17365D";

// "Prepared By" heading, with the place for the signature under it
const signatureCell = (label, slot, alignment, width) =>
  createTableCell(
    [
      new Paragraph({
        alignment,
        children: [createTextRun(label, { size: SIZE.signature, font: "Calibri" })],
      }),
      new Paragraph({ alignment, spacing: { after: 900 }, children: [marker(`LBSIG${slot.toUpperCase()}`)] }),
    ],
    { width, widthType: WidthType.DXA, verticalAlign: VerticalAlign.TOP, margins: { top: 0, bottom: 100 } }
  );

// Name / designation under the signature (marker + text)
const markedCell = (word, text, alignment, width, bottom) =>
  createTableCell(
    [new Paragraph({ alignment, children: [marker(word), createTextRun(text || "", { size: SIZE.signature })] })],
    { width, widthType: WidthType.DXA, verticalAlign: VerticalAlign.TOP, margins: { top: 0, bottom } }
  );

dayjs.extend(advancedFormat);
const longDate = (d) => (d && dayjs(d).isValid() ? dayjs(d).format("Do MMM YYYY") : "");
const dateLine = (text, after) =>
  createParagraph(text, {
    alignment: AlignmentType.LEFT,
    bold: true,
    size: SIZE.issueDate,
    color: "000000",
    font: "Calibri",
    spacing: { before: 0, after },
  });

// An amended report keeps its original issue date (the amendment's own date is in the table of
// amendments under the signatures). Others: the draft date. 600: the gap above the signatures.
const issueDateBlock = (reportConfig) => {
  const a = reportConfig.amendment;
  if (a) return [dateLine(`Original Issue Date: ${longDate(a.originalIssueDate) || "N/A"}`, 600)];
  return [dateLine(`Draft Issue Date: ${reportConfig.originalReportIssueDate || "N/A"}`, 600)];
};

// The table of amendments under the signatures: SL No. / Amendment Date / Reason / Page No.
// This amendment's date carries a white marker: the final puts in the day it is issued.
const AMEND_COLS = [900, 2100, 5186, 1600];
const AMEND_LINE = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const amendCell = (children, width) =>
  new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 40, bottom: 40, left: 80, right: 80 },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children })],
  });
const amendText = (text, bold = false) => new TextRun({ text: text || "", bold, size: 20, font: "Calibri", color: "000000" });
const amendmentRows = (a) => [
  new TableRow({
    children: [
      new TableCell({
        columnSpan: 3,
        width: { size: 9986, type: WidthType.DXA },
        margins: { top: 200, bottom: 80, left: 0, right: 0 },
        children: [new Paragraph({ children: [amendText(`This report is Amendment to the Test Report No: ${a.originalNumber}`, true)] })],
      }),
    ],
  }),
  new TableRow({
    children: [
      new TableCell({
        columnSpan: 3,
        width: { size: 9986, type: WidthType.DXA },
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        children: [
          new Table({
            width: { size: 9786, type: WidthType.DXA },
            columnWidths: AMEND_COLS,
            layout: TableLayoutType.FIXED,
            borders: {
              top: AMEND_LINE,
              bottom: AMEND_LINE,
              left: AMEND_LINE,
              right: AMEND_LINE,
              insideHorizontal: AMEND_LINE,
              insideVertical: AMEND_LINE,
            },
            rows: [
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: ["SL No.", "Amendment Date", "Reason for Amendment", "Page No."].map((h, i) => amendCell([amendText(h, true)], AMEND_COLS[i])),
              }),
              ...(a.rows || []).map(
                (r) =>
                  new TableRow({
                    cantSplit: true,
                    children: [
                      amendCell([amendText(String(r.sl))], AMEND_COLS[0]),
                      amendCell(r.current ? [marker("LBAMDATE"), amendText(longDate(new Date()))] : [amendText(longDate(r.date))], AMEND_COLS[1]),
                      amendCell([amendText(r.reason)], AMEND_COLS[2]),
                      amendCell([amendText(r.pages || "-")], AMEND_COLS[3]),
                    ],
                  })
              ),
            ],
          }),
          // a table cell ends with a paragraph
          new Paragraph({ spacing: { before: 0, after: 0 }, children: [] }),
        ],
      }),
    ],
  }),
];

export const createFirstPage = (comprehensiveData, reportConfig) => {
  // Draft names and designations: worked out on the server from Reports > Settings >
  // Signatories (Prepared / Reviewed: the test row's person when on the list, else the slot's
  // default; Authorized: the default). The final puts the people picked at issue in their place.
  const signer = (slot) => ({ name: "", designation: "", ...(reportConfig?.signers?.[slot] || {}) });
  // const addressLines = (comprehensiveData?.companyAddress ?? "N/A").split(
  //   /,\s*/
  // );

  const wrapByWords = (text, maxLen = 35, maxLines = 3) => {
    const words = text.split(/\s+/);
    const lines = [];
    let current = "";

    for (const w of words) {
      if ((current + " " + w).trim().length > maxLen && current) {
        lines.push(current);
        if (lines.length >= maxLines - 1) {
          // last line gets the rest
          lines.push(words.slice(words.indexOf(w)).join(" "));
          return lines;
        }
        current = w;
      } else {
        current = current ? `${current} ${w}` : w;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  const address = comprehensiveData?.companyAddress ?? "N/A";
  const wrappedAddress = wrapByWords(address, 35, 3).join("\n");

  return [
    // Test report heading
    createParagraph(
      `${(reportConfig?.content?.title || testTitle(comprehensiveData?.currentTestRow?.testName)).toUpperCase()} TEST REPORT`.trim(),
      {
        alignment: AlignmentType.CENTER,
        bold: true,
        size: SIZE.title,
        color: "1f497d",
        font: "Calibri",
        spacing: {
          before: 500,
          after: 500,
        },
      }
    ),

    // Submitted to text
    createParagraph("Submitted to:", {
      alignment: AlignmentType.CENTER,
      bold: true,
      size: SIZE.submittedTo,
      color: "0070c0",
      font: "Calibri",
      spacing: {
        after: 500,
      },
    }),

    // Company Logo Image (if provided)
    ...(reportConfig.companyLogoBase64
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: {
              after: 100,
            },
            children: [
              new ImageRun({
                data: reportConfig.companyLogoBase64,
                transformation: fitInBox(imageSizeOfDataUrl(reportConfig.companyLogoBase64), 340, 150),
              }),
            ],
          }),
        ]
      : []),

    // Company Name
    createParagraph((comprehensiveData?.companyName || "N/A").toUpperCase(), {
      alignment: AlignmentType.CENTER,
      bold: true,
      size: SIZE.company,
      color: COMPANY_COLOR,
      font: "Calibri",
      spacing: {
        after: 300,
      },
    }),

    // Company Address
    // createParagraph(comprehensiveData?.companyAddress || "N/A", {
    //   alignment: AlignmentType.CENTER,
    //   bold: true,
    //   size: 25,
    //   color: "1f497d",
    //   font: "Calibri",
    //   spacing: {
    //     after: 500,
    //   },
    // }),

    // new Paragraph({
    //   alignment: AlignmentType.CENTER,
    //   spacing: { after: 500 },
    //   children: addressLines.flatMap((line, idx) => [
    //     new TextRun({
    //       text: line,
    //       bold: true,
    //       size: 25,
    //       color: "1f497d",
    //       font: "Calibri",
    //     }),
    //     ...(idx < addressLines.length - 1 ? [new TextRun({ break: 1 })] : []),
    //   ]),
    // }),

    // createParagraph(
    //   (comprehensiveData?.companyAddress ?? "N/A").replace(/,\s*/g, ",\n"),
    //   {
    //     alignment: AlignmentType.CENTER,
    //     bold: true,
    //     size: 25,
    //     color: "1f497d",
    //     font: "Calibri",
    //     spacing: { after: 500 },
    //   }
    // ),

    createParagraph(wrappedAddress, {
      alignment: AlignmentType.CENTER,
      bold: true,
      size: SIZE.address,
      color: COMPANY_COLOR,
      font: "Calibri",
      spacing: { after: 500 },
    }),

    // Signature Table (Prepared By, Reviewed By, Authorized Signature), kept at the bottom of the
    // page: it grows upwards when the final puts the signatures in. Its first row is the date
    // (draft date; the final gets its issue date when it is made), so the date sits just above
    // the signatures.
    createDataTable(
      [
        // Row 0: the issue date, across the three columns
        new TableRow({
          children: [
            new TableCell({
              columnSpan: 3,
              width: { size: 9986, type: WidthType.DXA },
              children: issueDateBlock(reportConfig),
              verticalAlign: VerticalAlign.TOP,
              margins: { top: 0, bottom: 0, left: 0, right: 0 }, // the date at the page margin, as before
            }),
          ],
        }),

        // Row 1: Headers
        new TableRow({
          children: [
            signatureCell("Prepared By", "prepared", AlignmentType.CENTER, 3295),
            signatureCell("Reviewed By", "reviewed", AlignmentType.CENTER, 3295),
            signatureCell("Authorized Signature", "authorized", AlignmentType.CENTER, 3396),
          ],
        }),

        // Row 2: Names
        new TableRow({
          children: [
            markedCell("LBNAMEPREPARED", signer("prepared").name, AlignmentType.CENTER, 3295, 100),
            markedCell("LBNAMEREVIEWED", signer("reviewed").name, AlignmentType.CENTER, 3295, 100),
            markedCell("LBNAMEAUTHORIZED", signer("authorized").name, AlignmentType.CENTER, 3396, 100),
          ],
        }),

        // Row 3: Designations (each person's own, from the Signatories list)
        new TableRow({
          children: [
            markedCell("LBDESGPREPARED", signer("prepared").designation, AlignmentType.CENTER, 3295, 40),
            markedCell("LBDESGREVIEWED", signer("reviewed").designation, AlignmentType.CENTER, 3295, 40),
            markedCell("LBDESGAUTHORIZED", signer("authorized").designation, AlignmentType.CENTER, 3396, 40),
          ],
        }),

        // An amended report: "This report is Amendment to ..." and the table of amendments
        ...(reportConfig.amendment ? amendmentRows(reportConfig.amendment) : []),
      ],
      {
        // fixed widths across the text width (9986 twips): Word lays a floating table out
        // narrower when its widths are percentages
        width: 9986,
        widthType: WidthType.DXA,
        layout: TableLayoutType.FIXED,
        columnWidths: [3295, 3295, 3396],
        float: {
          horizontalAnchor: TableAnchorType.MARGIN,
          relativeHorizontalPosition: RelativeHorizontalPosition.CENTER,
          verticalAnchor: TableAnchorType.MARGIN,
          relativeVerticalPosition: RelativeVerticalPosition.BOTTOM,
          overlap: OverlapType.NEVER,
        },
        borders: {
          top: { style: "none", size: 0 },
          bottom: { style: "none", size: 0 },
          left: { style: "none", size: 0 },
          right: { style: "none", size: 0 },
          insideHorizontal: { style: "none", size: 0 },
          insideVertical: { style: "none", size: 0 },
        },
      }
    ),

  ];
};
