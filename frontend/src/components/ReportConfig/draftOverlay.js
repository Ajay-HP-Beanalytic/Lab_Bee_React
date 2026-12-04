// The on-screen preview can't draw Word's text watermark, so it shows DRAFT over each page in the
// same place. Spread into the sx of the box that holds the rendered document.
export const draftOverlaySx = {
  // lb-inserted-page: a page of a Word file put in as it is (reportPreview.js)
  "& section.docx-preview, & section.lb-inserted-page": { position: "relative" },
  "& section.docx-preview::after, & section.lb-inserted-page::after": {
    content: '"DRAFT"',
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%) rotate(-45deg)",
    fontFamily: "Calibri, Arial, sans-serif",
    fontWeight: 700,
    fontSize: "170px",
    letterSpacing: "6px",
    color: "rgba(127, 127, 127, 0.25)",
    pointerEvents: "none",
  },
};
