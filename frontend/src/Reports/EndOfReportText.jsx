import { AlignmentType, Paragraph, TextRun } from "docx";
import { createCaptionParagraph } from "./Report_Functions/docxHelpers";
import { disclaimerPoints, reportDisclaimerNoteText } from "./reportConstants";

// 11 pt; the "Disclaimer" heading 12 pt, as in the lab's reports
const run = (text, opts = {}) => new TextRun({ text, size: 22, font: "Calibri", color: "000000", ...opts });

/**
 * Disclaimer (5 points + the reproduction note) and the end-of-report line. Only the heading is
 * kept with its first point and the note with the end line: the points may run on to the next
 * page, so the disclaimer doesn't jump to a new page as one block and leave a gap that can't be
 * deleted in Word.
 */
export const endOfTheReportLine = () => [
  new Paragraph({
    alignment: AlignmentType.LEFT,
    keepNext: true,
    spacing: { before: 400, after: 100 },
    children: [run("Disclaimer", { bold: true, underline: {}, size: 24 })],
  }),
  ...disclaimerPoints.map(
    (point) =>
      new Paragraph({
        alignment: AlignmentType.LEFT,
        bullet: { level: 0 },
        spacing: { after: 60 },
        children: [run(point)],
      })
  ),
  new Paragraph({
    alignment: AlignmentType.LEFT,
    // with the end line: "END OF THE REPORT" is never alone on the last page
    keepNext: true,
    keepLines: true,
    spacing: { before: 160, after: 200 },
    children: [run(reportDisclaimerNoteText.replace(/\s+/g, " ").trim(), { bold: true })],
  }),
  createCaptionParagraph("-------------------- END OF THE REPORT --------------------", {
    alignment: "center",
    spacing: { before: 200, after: 200 },
  }),
];
