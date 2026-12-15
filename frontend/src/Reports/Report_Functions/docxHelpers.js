/**
 * Reusable utility functions for creating docx elements
 */

import {
  AlignmentType,
  Paragraph,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  VerticalAlign,
  Table,
  BorderStyle,
  ImageRun,
  PageBreak,
  LineRuleType,
} from "docx";
import { boldParts, stripBold } from "../../functions/boldText";
import { richBlocks } from "../../functions/richText";

/**
 * Creates a TextRun with default styling
 * @param {string} text - Text content
 * @param {object} options - Styling options
 * @param {boolean} options.bold - Bold text
 * @param {number} options.size - Font size in half points (default 22 = 11 pt, as in the lab's reports)
 * @param {string} options.font - Font family (default "Calibri")
 * @param {string} options.color - Text color (default "000000")
 * @returns {TextRun}
 */
export const createTextRun = (text, options = {}) => {
  return new TextRun({
    text: text || "",
    bold: options.bold || false,
    size: options.size || 22,
    font: options.font || "Calibri",
    color: options.color || "000000",
  });
};

/** Width / height of a PNG or JPEG data URL; null if it can't be told */
export const imageSizeOfDataUrl = (dataUrl) => {
  try {
    const bin = atob(String(dataUrl).split(",")[1].slice(0, 400000));
    const at = (i) => bin.charCodeAt(i);
    if (at(0) === 0x89 && at(1) === 0x50) {
      return { width: (at(16) << 24) + (at(17) << 16) + (at(18) << 8) + at(19), height: (at(20) << 24) + (at(21) << 16) + (at(22) << 8) + at(23) };
    }
    if (at(0) === 0xff && at(1) === 0xd8) {
      let i = 2;
      while (i < bin.length - 9) {
        if (at(i) !== 0xff) return null;
        const m = at(i + 1);
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
          return { width: (at(i + 7) << 8) + at(i + 8), height: (at(i + 5) << 8) + at(i + 6) };
        }
        i += 2 + (at(i + 2) << 8) + at(i + 3);
      }
    }
  } catch {
    // not readable: the caller uses its box
  }
  return null;
};

/** The size that fits inside a box and keeps the proportions, so nothing is ever stretched */
export const fitInBox = (size, maxW, maxH) => {
  if (!size?.width || !size?.height) return { width: maxW, height: maxH };
  const k = Math.min(maxW / size.width, maxH / size.height);
  return { width: Math.round(size.width * k), height: Math.round(size.height * k) };
};

/**
 * Creates a Paragraph for captions with default styling
 * @param {String} text - Caption text
 * @param {Object} options - Styling Options
 * @param {boolean} options.bold - Bold text (default true)
 * @param {number} options.size - Font size in half points (default 22)
 * @param {string} options.font - Font family
 * @param {string} options.color - Text color
 * @param {AlignmentType} options.alignment - Paragraph alignment (default LEFT)
 * @param {number} options.before - Spacing before (default 100)
 * @param {number} options.after - Spacing after (default 100)
 * @returns {Paragraph}
 */
export const createCaptionParagraph = (text, options = {}) => {
  return new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    ...(options.keepNext ? { keepNext: true } : {}),
    spacing: {
      before: options.before || 100,
      after: options.after || 100,
    },
    children: [
      new TextRun({
        text: text || "",
        bold: options.bold !== undefined ? options.bold : true,
        size: options.size || 22,
        ...(options.underline ? { underline: {} } : {}),
        font: options.font || "Calibri",
        color: options.color || "000000",
      }),
    ],
  });
};

/**
 * Creates a paragraph with text runs
 * @param {string|string[]} text - Text content (string or array of strings)
 * @param {object} options - Paragraph options
 * @param {string} options.alignment - Alignment (LEFT, CENTER, RIGHT)
 * @param {boolean} options.bold - Bold text
 * @param {number} options.size - Font size
 * @param {object} options.spacing - Spacing configuration
 * @returns {Paragraph}
 */
export const createParagraph = (text, options = {}) => {
  const texts = Array.isArray(text) ? text : [text];

  return new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    spacing: options.spacing || {},
    ...(options.keepNext ? { keepNext: true } : {}),
    children: texts.map((t) =>
      createTextRun(t, {
        bold: options.bold,
        size: options.size,
        font: options.font,
        color: options.color,
      })
    ),
  });
};

/**
 * A paragraph whose words between ** and ** are bold (observations typed with the B button)
 * @param {string} text - Text with **bold** marks
 * @param {object} options - alignment, size, font, color, spacing
 * @returns {Paragraph}
 */
export const createBoldMarkedParagraph = (text, options = {}) => {
  const parts = boldParts(text);
  return new Paragraph({
    alignment: options.alignment || AlignmentType.LEFT,
    spacing: options.spacing || {},
    children: (parts.length ? parts : [{ text: "", bold: false }]).map((p) =>
      createTextRun(p.text, { bold: p.bold, size: options.size, font: options.font, color: options.color })
    ),
  });
};

/**
 * Paragraphs of formatted text (observations written in the rich text editor, or older
 * plain text): bold, italic, underline, and lists with "•" / "1." in front.
 * @param {string} value - HTML from the editor, or plain text
 * @param {object} options - alignment, size, font, color
 * @returns {Paragraph[]} (one empty paragraph when there is no text)
 */
export const createRichParagraphs = (value, options = {}) => {
  const blocks = richBlocks(value);
  const run = (r) =>
    r.break
      ? new TextRun({ break: 1 })
      : new TextRun({
          text: r.text,
          bold: !!r.bold,
          italics: !!r.italic,
          ...(r.underline ? { underline: {} } : {}),
          size: options.size || 22,
          font: options.font || "Calibri",
          color: options.color || "000000",
        });
  if (!blocks.length) return [createParagraph(options.empty ?? "", { alignment: options.alignment, keepNext: options.keepNext })];
  return blocks.map(
    (b) =>
      new Paragraph({
        // list items are left aligned with their marker, so they read as a list
        alignment: b.list ? AlignmentType.LEFT : options.alignment || AlignmentType.LEFT,
        ...(options.keepNext ? { keepNext: true } : {}),
        ...(b.list ? { indent: { left: 240 + (b.level || 0) * 240, hanging: 200 } } : {}),
        children: [
          ...(b.list ? [createTextRun(b.list === "bullet" ? "•  " : `${b.number}.  `, options)] : []),
          ...b.runs.map(run),
        ],
      })
  );
};

/** A table cell with formatted text, centered ("N/A" when empty) */
export const createRichCell = (value, options = {}) =>
  createTableCell(createRichParagraphs(value, { alignment: AlignmentType.CENTER, empty: "N/A", keepNext: options.keepNext }), {
    ...options,
    alignment: AlignmentType.CENTER,
  });

/**
 * A centered data cell whose **bold** marked words are bold ("N/A" when empty)
 * @param {string} text - Cell text with **bold** marks
 * @param {object} options - Cell options (width...)
 * @returns {TableCell}
 */
export const createBoldMarkedCell = (text, options = {}) =>
  createTableCell([createBoldMarkedParagraph(stripBold(text).trim() ? text : "N/A", { alignment: AlignmentType.CENTER })], {
    ...options,
    alignment: AlignmentType.CENTER,
  });

/**
 * Creates a table cell with common styling
 * @param {string|Paragraph[]} content - Cell content (string or array of Paragraphs)
 * @param {object} options - Cell options
 * @param {number} options.width - Width percentage (1-100)
 * @param {string} options.alignment - Text alignment
 * @param {string} options.verticalAlign - Vertical alignment
 * @param {boolean} options.bold - Bold text
 * @param {number} options.size - Font size
 * @param {string} options.shading - Background color (hex)
 * @param {number} options.rowSpan - Row span
 * @param {object} options.margins - Cell margins
 * @returns {TableCell}
 */
export const createTableCell = (content, options = {}) => {
  const cellConfig = {
    verticalAlign: options.verticalAlign || VerticalAlign.CENTER,
  };

  // Add width if specified
  if (options.width) {
    cellConfig.width = {
      size: options.width,
      type: options.widthType || WidthType.PERCENTAGE,
    };
  }

  // Add margins (default to 20 top/bottom)
  cellConfig.margins = options.margins || {
    top: 20,
    bottom: 20,
  };

  // Add shading if specified
  if (options.shading) {
    cellConfig.shading = {
      fill: options.shading,
    };
  }

  // Add rowSpan if specified
  if (options.rowSpan) {
    cellConfig.rowSpan = options.rowSpan;
  }

  // Create children based on content type
  if (typeof content === "string") {
    cellConfig.children = [
      createParagraph(content, {
        alignment: options.alignment || AlignmentType.LEFT,
        keepNext: options.keepNext,
        bold: options.bold,
        size: options.size,
        font: options.font,
        color: options.color,
      }),
    ];
  } else if (Array.isArray(content)) {
    cellConfig.children = content;
  } else {
    cellConfig.children = [content];
  }

  return new TableCell(cellConfig);
};

/**
 * Creates a header cell with standard styling
 * @param {string} text - Header text
 * @param {object} options - Additional options
 * @param {number} options.width - Width percentage
 * @returns {TableCell}
 */
export const createHeaderCell = (text, options = {}) => {
  return createTableCell(text, {
    ...options,
    alignment: AlignmentType.CENTER,
    bold: true,
  });
};

/**
 * Creates a data cell with standard styling
 * @param {string} text - Cell text
 * @param {object} options - Additional options
 * @param {number} options.width - Width percentage
 * @param {string} options.alignment - Text alignment (defaults to LEFT)
 * @returns {TableCell}
 */
export const createDataCell = (text, options = {}) => {
  return createTableCell(text || "N/A", {
    ...options,
    alignment: options.alignment || AlignmentType.LEFT,
    textWrapping: true,
  });
};

/**
 * Creates a centered data cell
 * @param {string} text - Cell text
 * @param {object} options - Additional options
 * @returns {TableCell}
 */
export const createCenteredDataCell = (text, options = {}) => {
  return createDataCell(text, {
    ...options,
    alignment: AlignmentType.CENTER,
  });
};

/**
 * Normalize cell value to string
 * @param {any} value - Value to normalize
 * @returns {string}
 */
export const normalizeValue = (value) => {
  if (value === null || value === undefined || value === "") {
    return "N/A";
  }
  return String(value);
};

/**
 * Create a multi-column data table with borders
 * @param {Array} rows - Array of TableRow objects (column headers and data rows)
 * @param {Object} options - Table customization options
 * @param {number} options.width - Table width percentage (default 100)
 * @param {Object} options.borders - Custom border configuration
 * @param {number[]} options.columnWidths - Column widths in twips, for columns that are not equal
 * @param {Object} options.float - Position on the page, for a table that does not follow the text
 * @returns {Table} - docx Table object
 */
export const createDataTable = (rows, options = {}) => {
  return new Table({
    width: {
      size: options.width || 100,
      type: options.widthType || WidthType.PERCENTAGE,
    },
    ...(options.columnWidths ? { columnWidths: options.columnWidths } : {}),
    ...(options.layout ? { layout: options.layout } : {}),
    ...(options.float ? { float: options.float } : {}),
    borders: options.borders || {
      top: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
      left: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
      right: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "000000" },
    },
    margins: {
      top: 20,
      bottom: 20,
    },
    rows: rows,
  });
};

/**
 * Creates a Paragraph for table headings with default styling
 * @param {string} text - Heading text
 * @param {Object} options - Styling options
 * @param {string} options.heading - Heading level (default "Heading2")
 * @param {number} options.before - Spacing before (default 400)
 * @param {number} options.after - Spacing after (default 100)
 * @param {AlignmentType} options.alignment - Text alignment (default CENTER)
 * @returns {Paragraph}
 */
export const createTableHeadingParagraph = (text, options = {}) => {
  return new Paragraph({
    text: text,
    heading: options.heading || "Heading2",
    spacing: {
      before: options.before || 400,
      after: options.after || 100,
    },
    alignment: options.alignment || AlignmentType.CENTER,
    // with its table: never alone at the bottom of a page
    keepNext: true,
  });
};

/**
 * Creates a Paragraph for table headings with default styling
 * @param {string} text - Heading text
 * @param {Object} options - Styling options
 * @param {string} options.heading - Heading level (default "Heading1")
 * @param {number} options.before - Spacing before (default 100)
 * @param {number} options.after - Spacing after (default 100)
 * @param {AlignmentType} options.alignment - Text alignment (default CENTER)
 * @returns {Paragraph}
 */
export const createHeadingParagraph = (text, options = {}) => {
  return new Paragraph({
    text: text,
    heading: options.heading || "Heading2",
    spacing: {
      before: options.before || 400,
      after: options.after || 100,
    },
    alignment: options.alignment || AlignmentType.CENTER,
  });
};

/**
 * Creates a single image paragraph
 * @param {string} base64Data - Base64 image data
 * @param {Object} options - Image options
 * @param {number} options.width - Image width in pixels (default 500)
 * @param {number} options.height - Image height in pixels (default 350)
 * @param {string} options.caption - Image caption text
 * @param {AlignmentType} options.alignment - Image alignment (default CENTER)
 * @returns {Array} Array of Paragraphs (image + optional caption)
 */
export const createImageParagraph = (base64Data, options = {}) => {
  const elements = [];

  // Add image paragraph
  elements.push(
    new Paragraph({
      alignment: options.alignment || AlignmentType.CENTER,
      spacing: {
        before: options.spacingBefore || 200,
        after: options.caption ? 50 : 200,
      },
      children: [
        new ImageRun({
          data: base64Data,
          transformation: {
            width: options.width || 500,
            height: options.height || 350,
          },
        }),
      ],
    })
  );

  // Add caption if provided
  if (options.caption) {
    elements.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: {
          before: 50,
          after: 200,
        },
        children: [
          new TextRun({
            text: options.caption,
            size: 18,
            font: "Calibri",
            color: "000000",
            italics: true,
          }),
        ],
      })
    );
  }

  return elements;
};

/**
 * Creates multiple image paragraphs from an array of base64 images
 * @param {Array<string>} imagesBase64 - Array of base64 image data
 * @param {Object} options - Image options
 * @param {number} options.width - Image width in pixels (default 500)
 * @param {number} options.height - Image height in pixels (default 350)
 * @param {string} options.captionPrefix - Caption prefix (e.g., "Figure")
 * @param {Function} options.captionFormatter - Custom caption formatter function(index, total)
 * @param {AlignmentType} options.alignment - Image alignment (default CENTER)
 * @param {number} options.imagesPerRow - Number of images per row for grid layout (default 1 - vertical)
 * @returns {Array} Array of all image and caption Paragraphs
 */
export const createMultipleImageParagraphs = (imagesBase64, options = {}) => {
  if (!imagesBase64 || imagesBase64.length === 0) {
    return [];
  }

  const imagesPerRow = options.imagesPerRow || 1;

  // If imagesPerRow > 1, use grid layout
  if (imagesPerRow > 1) {
    return createImageGrid(imagesBase64, options);
  }

  // Otherwise, use vertical layout (original behavior)
  const elements = [];

  imagesBase64.forEach((base64Data, index) => {
    let caption = null;

    // Generate caption if formatter or prefix provided
    if (options.captionFormatter) {
      caption = options.captionFormatter(index + 1, imagesBase64.length);
    } else if (options.captionPrefix) {
      caption = `${options.captionPrefix} ${index + 1}`;
    }

    // Add image and caption
    elements.push(
      ...createImageParagraph(base64Data, {
        ...options,
        caption,
      })
    );
  });

  return elements;
};

/**
 * Creates a grid layout for images (side-by-side)
 * @param {Array<string>} imagesBase64 - Array of base64 image data
 * @param {Object} options - Image options
 * @param {number} options.imagesPerRow - Number of images per row (default 2)
 * @param {number} options.width - Image width in pixels (default 250)
 * @param {number} options.height - Image height in pixels (default 200)
 * @param {string} options.captionPrefix - Caption prefix (e.g., "Figure")
 * @param {Function} options.captionFormatter - Custom caption formatter function(index, total)
 * @returns {Array} Array containing table(s) with images in grid layout
 */
export const createImageGrid = (imagesBase64, options = {}) => {
  if (!imagesBase64 || imagesBase64.length === 0) {
    return [];
  }

  const imagesPerRow = options.imagesPerRow || 2;
  const imageWidth = options.width || 250;
  const imageHeight = options.height || 200;
  const cellWidthPercent = Math.floor(100 / imagesPerRow);

  const elements = [];
  const rows = [];

  // Group images into rows
  for (let i = 0; i < imagesBase64.length; i += imagesPerRow) {
    const rowImages = imagesBase64.slice(i, i + imagesPerRow);
    const rowCells = [];

    rowImages.forEach((base64Data, indexInRow) => {
      const globalIndex = i + indexInRow;
      let caption = null;

      // Generate caption
      if (options.captionFormatter) {
        caption = options.captionFormatter(
          globalIndex + 1,
          imagesBase64.length
        );
      } else if (options.captionPrefix) {
        caption = `${options.captionPrefix} ${globalIndex + 1}`;
      }

      // Create cell with image and caption
      const cellChildren = [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 100, after: 50 },
          children: [
            new ImageRun({
              data: base64Data,
              transformation: {
                width: imageWidth,
                height: imageHeight,
              },
            }),
          ],
        }),
      ];

      // Add caption if exists
      if (caption) {
        cellChildren.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 50, after: 100 },
            children: [
              new TextRun({
                text: caption,
                size: 18,
                font: "Calibri",
                color: "000000",
                italics: true,
              }),
            ],
          })
        );
      }

      rowCells.push(
        new TableCell({
          width: { size: cellWidthPercent, type: WidthType.PERCENTAGE },
          verticalAlign: VerticalAlign.TOP,
          margins: { top: 100, bottom: 100, left: 100, right: 100 },
          children: cellChildren,
        })
      );
    });

    // Add empty cells if row is incomplete
    while (rowCells.length < imagesPerRow) {
      rowCells.push(
        new TableCell({
          width: { size: cellWidthPercent, type: WidthType.PERCENTAGE },
          children: [new Paragraph({ text: "" })],
        })
      );
    }

    rows.push(new TableRow({ children: rowCells }));
  }

  // Create table with all rows
  elements.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.NONE, size: 0 },
        bottom: { style: BorderStyle.NONE, size: 0 },
        left: { style: BorderStyle.NONE, size: 0 },
        right: { style: BorderStyle.NONE, size: 0 },
        insideHorizontal: { style: BorderStyle.NONE, size: 0 },
        insideVertical: { style: BorderStyle.NONE, size: 0 },
      },
      rows: rows,
    })
  );

  return elements;
};

/**
 * Numbers the report's tables in the order they are printed ("Table 01: ...", "Table 02: ...").
 * A title saved with a number of its own ("Table 03: Random Vibration") is renumbered.
 * @returns {(title: string) => string}
 */
export const tableNumbering = () => {
  let n = 0;
  return (title) => {
    n += 1;
    const rest = String(title || "").replace(/^\s*Table\s*\d+\s*[:.-]?\s*/i, "").trim();
    return `Table ${String(n).padStart(2, "0")}${rest ? `: ${rest}` : ""}`;
  };
};

/**
 * A page break, marked so that a page break right before a new section can be left out. Its line
 * is only 1 pt high: a full page still has room for it, so it never spills onto the next page by
 * itself (which would leave an empty page, the break then moving the text one page further).
 */
export const pageBreakParagraph = () => {
  const p = new Paragraph({
    spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT },
    children: [new PageBreak(), new TextRun({ text: "", size: 2 })],
  });
  p.lbPageBreak = true;
  return p;
};

/**
 * The page breaks of a page's content moved into the paragraph after them (as its first run), so
 * that in Word one Backspace before that heading takes the break out and the heading keeps its
 * look. (Backspace before a paragraph after a break paragraph merges the two instead: the break
 * stays, and once it is deleted too the heading has taken the break paragraph's 1 pt line.) A break
 * before a table stays a paragraph of its own.
 * @param {Array} children - a page section's paragraphs and tables
 * @returns {Array}
 */
export const breaksIntoNextParagraph = (children) =>
  children.filter((c, i) => {
    const next = children[i + 1];
    if (!c?.lbPageBreak || !(next instanceof Paragraph) || next.lbPageBreak) return true;
    next.addRunToFront(new PageBreak());
    return false;
  });
