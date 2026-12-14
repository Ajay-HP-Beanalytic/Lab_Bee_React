/**
 * Appendix A: the test photos, kept on the server per report (Photos step of the builder).
 *
 * Two arrangements:
 *  - sample wise: Sample Serial Number: 001 -> BEFORE TEST, TEST SETUP, the axes, DURING TEST,
 *    AFTER TEST; then Sample Serial Number: 002 -> ... (ESS: per stage, its printouts follow its
 *    photos)
 *  - all together: the same places once, with an optional group heading inside each.
 *
 * Each photo keeps its proportions inside its box, so tall and wide photos are never stretched.
 */

import { AlignmentType, ImageRun, Paragraph, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import { FAMILIES, batchOfGroup, groupTitle, pageBreaksOf, photoModeOf, samplesOf, testTitle } from "./reportLayouts";
import { createCaptionParagraph, fitInBox, pageBreakParagraph } from "./Report_Functions/docxHelpers";

const PHASES = [
  ["before", "BEFORE TEST:"],
  ["setup", "TEST SETUP:"],
  ["axes", null],
  ["during", "DURING TEST:"],
  ["after", "AFTER TEST:"],
];
const AXES = [
  ["axis_x", "X-axis"],
  ["axis_y", "Y-axis"],
  ["axis_z", "Z-axis"],
];

// Boxes (px) a photo is fitted into
const BOX = { half: { w: 310, h: 235 }, full: { w: 620, h: 440 } };
const fit = (p, layout) => {
  const box = BOX[layout] || BOX.half;
  return fitInBox({ width: p.width, height: p.height }, box.w, box.h);
};

const NONE = { style: "none", size: 0, color: "FFFFFF" };
const BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE };

// Width (px, 15 twips each) a photo is centred in: the text width of a portrait page, or one of
// the two cells of a photo row (less Word's cell padding)
const TEXT_WIDTH_PX = 9986 / 15;
const CELL_WIDTH_PX = (9986 / 2 - 216) / 15;
const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };

// The photo's label (e.g. its sample serial number), bold, lined up with the photo's left or
// right edge (not the page's), or centred
const labelParagraph = (p, size, inTable, place) => {
  const align = ALIGN[p.labelAlign] ? p.labelAlign : "center";
  const room = Math.max(0, ((inTable ? CELL_WIDTH_PX : TEXT_WIDTH_PX) - size.width) / 2);
  const indent = align === "left" ? { left: Math.round(room * 15) } : align === "right" ? { right: Math.round(room * 15) } : undefined;
  return new Paragraph({
    alignment: ALIGN[align],
    ...(indent ? { indent } : {}),
    keepNext: place === "top" && !inTable,
    spacing: place === "top" ? { before: 80, after: 20 } : { before: 20, after: p.caption ? 0 : 80 },
    children: [new TextRun({ text: p.label, bold: true, size: 20, font: "Calibri", color: "000000" })],
  });
};

const labelOf = (p) => ((p?.label || "").trim() ? { ...p, label: p.label.trim() } : null);
const labelPlaceOf = (p) => (labelOf(p) ? (p.labelPlace === "bottom" ? "bottom" : "top") : null);

// A photo with its label (above or below it) and its caption under it. In the photo table
// nothing is "keep with next": the row can't break across pages anyway, and a kept row would drag
// the rows after it (and the headings before it) onto the next page, leaving a near-empty page behind.
// room: in a row of two, the label places of the other photo - an empty line of a label's height
// is kept where only the other photo has a label, so the two photos (and captions) line up.
const photoParagraphs = (p, layout, inTable = false, room = {}) => {
  const size = fit(p, layout);
  const label = labelOf(p);
  const below = label && p.labelPlace === "bottom";
  const top = label && !below;
  const blank = (place) => labelParagraph({ ...p, label: "\u00A0", labelAlign: "center" }, size, inTable, place);
  return [
    ...(top ? [labelParagraph(label, size, inTable, "top")] : room.top ? [blank("top")] : []),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: !inTable && (!!p.caption || !!below),
      spacing: { before: top || room.top ? 0 : 80, after: p.caption || below || room.bottom ? 20 : 80 },
      children: [new ImageRun({ data: p.dataUrl, transformation: size })],
    }),
    ...(below ? [labelParagraph(label, size, inTable, "bottom")] : room.bottom ? [blank("bottom")] : []),
    ...(p.caption
      ? [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 80 },
            children: [new TextRun({ text: p.caption, italics: true, size: 20, font: "Calibri", color: "333333" })],
          }),
        ]
      : []),
  ];
};

const cell = (children) =>
  new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, verticalAlign: VerticalAlign.TOP, borders: BORDERS, children });

// Half-width photos side by side, two to a row of one borderless table (a photo is moved to
// another place in Word by dragging it, or cut and paste, into another cell); full-width ones
// alone, and a single photo in the middle of the page
function layoutPhotos(list) {
  const out = [];
  let run = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1) {
      out.push(...photoParagraphs(run[0], "half"));
      run = [];
      return;
    }
    const rows = [];
    for (let i = 0; i < run.length; i += 2) {
      const [a, b] = [run[i], run[i + 1]];
      // where the other photo of the row has a label, this one keeps the same room
      const roomFor = (other) => ({ top: labelPlaceOf(other) === "top", bottom: labelPlaceOf(other) === "bottom" });
      rows.push(
        new TableRow({
          cantSplit: true,
          children: [
            cell(photoParagraphs(a, "half", true, b ? roomFor(b) : {})),
            cell(b ? photoParagraphs(b, "half", true, roomFor(a)) : [new Paragraph({ children: [] })]),
          ],
        })
      );
    }
    out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: BORDERS, rows }));
    run = [];
  };
  for (const p of list) {
    if (p.layout === "full") {
      flush();
      out.push(...photoParagraphs(p, "full"));
    } else run.push(p);
  }
  flush();
  return out;
}

const heading = (text, { size, before, after, underline, center = false }) =>
  new Paragraph({
    keepNext: true,
    alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
    spacing: { before, after },
    children: [new TextRun({ text, bold: true, size, font: "Calibri", color: "000000", ...(underline ? { underline: {} } : {}) })],
  });
const phaseHeading = (text) => heading(text, { size: 22, before: 240, after: 80, underline: true });
// a sample's serial number / a batch or group name: centred; BEFORE TEST, TEST SETUP ...: left
const groupHeading = (text) => heading(text, { size: 22, before: 160, after: 60, underline: true, center: true });
const sampleHeading = (text) => heading(text, { size: 24, before: 400, after: 60, underline: true, center: true });

// "... TEST PHOTOS": blue, underlined and centred, as in the lab's reports. On a new page: after a
// page break (Delete / Backspace takes it out in Word; "page break before" would not)
const photosTitle = (text, newPage = false) => [
  ...(newPage ? [pageBreakParagraph()] : []),
  new Paragraph({
    keepNext: true,
    alignment: AlignmentType.CENTER,
    spacing: { before: 240, after: 160 },
    children: [new TextRun({ text, bold: true, size: 28, font: "Calibri", color: "1F497D", underline: {} })],
  }),
];

// Each axis: its name, centred over its photos (side by side)
const axisHeading = (text) => heading(text, { size: 22, before: 160, after: 40, underline: true, center: true });
const axisPhotos = (photos) =>
  AXES.flatMap(([phase, label]) => {
    const own = photos.filter((p) => p.phase === phase);
    return own.length ? [axisHeading(label), ...layoutPhotos(own)] : [];
  });

// One phase after another, for the photos given (noSetupTitle: the part's title already says it)
const byPhase = (photos, withGroups, noSetupTitle = false) => {
  const out = [];
  for (const [phase, title] of PHASES) {
    if (phase === "axes") {
      const all = photos.filter((p) => AXES.some(([k]) => k === p.phase));
      const labels = withGroups ? [...new Set(all.map((p) => (p.group || "").trim()))] : [null];
      for (const label of labels) {
        if (label) out.push(groupHeading(label));
        out.push(...axisPhotos(label === null ? all : all.filter((p) => (p.group || "").trim() === label)));
      }
      continue;
    }
    const list = photos.filter((p) => p.phase === phase);
    if (!list.length) continue;
    if (!(noSetupTitle && phase === "setup")) out.push(phaseHeading(title));
    if (!withGroups) {
      out.push(...layoutPhotos(list));
      continue;
    }
    // consecutive photos of the same group under one heading
    let run = [];
    let label = null;
    const flush = () => {
      if (!run.length) return;
      if (label) out.push(groupHeading(label));
      out.push(...layoutPhotos(run));
      run = [];
    };
    for (const p of list) {
      const l = (p.group || "").trim() || null;
      if (run.length && l !== label) flush();
      label = l;
      run.push(p);
    }
    flush();
  }
  return out;
};

/**
 * Appendix A in parts: [{ group, elements }]. A group's graphs and documents are printed right
 * after its part (see MainReportDocument), which is how an ESS report alternates its photos and
 * its printouts: pre-vibration, thermal cycling, post-vibration.
 */
export const testPhotoParts = (comprehensiveData, reportConfig) => {
  const content = reportConfig?.content;
  const photos = (reportConfig?.photos || []).filter((p) => p.dataUrl && p.phase !== "graph");
  const samples = samplesOf(content, photos);
  const mode = photoModeOf(content);

  const perTest = mode === "sample" && FAMILIES[content?.family]?.photoGroups === "test";
  // a batch report: each batch has its own titles (TEST SETUP PHOTOS / BATCH-01), as in the lab's reports
  const byBatch = mode === "sample" && samples.some((g) => batchOfGroup(g) != null);
  const free = photos.filter((p) => !(p.group || "").trim());
  const title = photos.length
    ? [
        createCaptionParagraph("APPENDIX-A", { alignment: AlignmentType.RIGHT, size: 24, keepNext: true }),
        // ESS: each stage has its own title, as in the lab's reports
        ...((perTest || byBatch) && !free.length ? [] : photosTitle(`${(content?.title || testTitle(comprehensiveData?.currentTest_testName)).toUpperCase()} TEST PHOTOS`.trim())),
      ]
    : [];

  if (mode !== "sample") return [{ group: null, elements: [...title, ...byPhase(photos, true)] }];

  const parts = [{ group: null, elements: [...title, ...byPhase(free, false)] }];
  // a batch / stage on a new page (after the first), unless switched off in the builder (Photos step > Pages)
  const stagePages = pageBreaksOf(content).stages;
  let stagesPrinted = 0;
  for (const label of samples) {
    const own = photos.filter((p) => (p.group || "").trim() === label);
    const batch = batchOfGroup(label) != null;
    const setupOnly = own.every((p) => p.phase === "setup");
    // a batch (or ESS stage) starts a new page, after the first
    const heading = batch
      ? [...photosTitle(setupOnly ? "TEST SETUP PHOTOS" : "TEST PHOTOS", stagePages && stagesPrinted > 0), ...photosTitle(groupTitle(content, label).toUpperCase())]
      : perTest
        ? photosTitle(`${label.toUpperCase()} PHOTOS`, stagePages && stagesPrinted > 0)
        : [sampleHeading(label)];
    if (own.length) stagesPrinted += 1;
    parts.push({
      group: label,
      elements: own.length ? [...heading, ...byPhase(own, false, (batch && setupOnly) || (perTest && /setup/i.test(label)))] : [],
    });
  }
  return parts;
};
