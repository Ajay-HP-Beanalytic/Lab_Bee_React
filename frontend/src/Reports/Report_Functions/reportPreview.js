/**
 * The in-app preview of a report (docx-preview), with the Word files put in as they are (e.g. the
 * vibration controller's graph report) shown with their own pages.
 *
 * docx-preview can't draw a Word "altChunk" (a Word file inside the report, see
 * embeddedDocuments.js), so the report is drawn with a marked note in each one's place, and then
 * each inner Word file is drawn by itself and its pages put in where the note is.
 */
import JSZip from "jszip";
import { renderAsync } from "docx-preview";

const NOTE = "LBPREVIEWDOC";
const noteXml = (n) =>
  '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
  `<w:r><w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/></w:rPr><w:t>${NOTE}${n}X</w:t></w:r>` +
  '<w:r><w:rPr><w:i/><w:color w:val="808080"/><w:sz w:val="20"/></w:rPr>' +
  "<w:t>[ Test document - inserted here as it is ]</w:t></w:r></w:p>";

/**
 * The report with a marked note in place of each Word file put in, and those files
 * @returns {Promise<{ blob: Blob, docs: Uint8Array[] }>} docs[n] goes where note n is (null: can't be read)
 */
const splitReport = async (blob) => {
  try {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const doc = await zip.file("word/document.xml")?.async("string");
    if (!doc || !doc.includes("<w:altChunk")) return { blob, docs: [] };
    const rels = (await zip.file("word/_rels/document.xml.rels")?.async("string")) || "";
    const targetOf = (rid) => {
      const rel = (rels.match(/<Relationship\b[^>]*\/>/g) || []).find((r) => r.includes(`Id="${rid}"`));
      return rel?.match(/Target="([^"]+)"/)?.[1] || null;
    };
    const ids = [];
    const marked = doc.replace(/<w:altChunk\b[^>]*\/>/g, (tag) => {
      ids.push(tag.match(/r:id="([^"]+)"/)?.[1] || "");
      return noteXml(ids.length - 1);
    });
    const docs = await Promise.all(
      ids.map(async (rid) => {
        const target = targetOf(rid);
        if (!target || !/\.docx$/i.test(target)) return null;
        const file = zip.file(`word/${target.replace(/^\/?(word\/)?/, "")}`);
        if (!file) return null;
        return file.async("uint8array");
      })
    );
    zip.file("word/document.xml", marked);
    return { blob: await zip.generateAsync({ type: "blob" }), docs };
  } catch {
    return { blob, docs: [] };
  }
};

const pageLook = { background: "white", boxShadow: "0 0 10px rgba(0, 0, 0, 0.5)", marginBottom: "30px" };

/**
 * Draws the report into the container (emptied first).
 * @param {Blob} blob - the report (.docx)
 * @param {HTMLElement} container
 * @param {object} options - docx-preview options (className, inWrapper: true ...)
 */
export const renderReportPreview = async (blob, container, options) => {
  const { blob: main, docs } = await splitReport(blob);
  container.innerHTML = "";
  await renderAsync(main, container, null, options);
  const className = options?.className || "docx";

  for (const [n, bytes] of docs.entries()) {
    const mark = [...container.querySelectorAll("span")].find((s) => s.textContent.includes(`${NOTE}${n}X`));
    const host = mark?.closest(`section.${className}`);
    if (!host) continue;
    const para = mark.closest("p");
    if (!bytes) {
      // not a file the preview can draw: the note stays (without its marker)
      mark.textContent = "";
      continue;
    }
    try {
      const own = `${className}-doc${n}`; // its own styles, apart from the report's
      const box = document.createElement("div");
      await renderAsync(bytes, box, null, { ...options, className: own, inWrapper: false, renderHeaders: false, renderFooters: false });
      const pages = [...box.querySelectorAll(`section.${own}`)];
      if (!pages.length) throw new Error("nothing drawn");
      [...box.querySelectorAll("style")].forEach((s) => container.prepend(s));
      pages.forEach((p) => {
        Object.assign(p.style, pageLook);
        p.classList.add("lb-inserted-page"); // DRAFT across it, as on the report's pages
      });
      // the page only had the note: the file's pages take its place
      const article = host.querySelector(":scope > article");
      const onlyNote = article && article.textContent.replace(/\s+/g, "") === para?.textContent.replace(/\s+/g, "");
      host.after(...pages);
      if (onlyNote) host.remove();
      else para?.remove();
    } catch {
      mark.textContent = "";
    }
  }
};
