// Formatted text (observations): stored as a small HTML subset written by the TipTap
// editor (components/RichTextEditor.jsx): paragraphs, bold, italic, underline, bullet and
// numbered lists. Older values are plain text (maybe with **bold** marks): they are
// turned into the same HTML when shown or printed, so nothing has to be converted in MySQL.

import DOMPurify from "dompurify";
import { boldParts } from "./boldText";

const ALLOWED_TAGS = ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li"];

/** True when the value was written by the editor (HTML), false for older plain text */
export const isHtml = (value) => /<\/?(p|br|strong|b|em|i|u|ul|ol|li)\b[^>]*>/i.test(String(value ?? ""));

const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Safe HTML of a value: editor HTML is cleaned; plain text becomes paragraphs (**bold** kept) */
export const toHtml = (value) => {
  const v = String(value ?? "");
  if (!v.trim()) return "";
  if (isHtml(v)) return sanitizeRichHtml(v);
  return v
    .split(/\r?\n/)
    .map((line) => `<p>${boldParts(line).map((p) => (p.bold ? `<strong>${escapeHtml(p.text)}</strong>` : escapeHtml(p.text))).join("")}</p>`)
    .join("");
};

/** Only the formatting tags above, no attributes (no links, scripts or styles) */
export const sanitizeRichHtml = (html) => DOMPurify.sanitize(String(html ?? ""), { ALLOWED_TAGS, ALLOWED_ATTR: [] });

/**
 * The text as blocks for the Word report:
 * [{ list: null | "bullet" | "number", number, runs: [{ text, bold, italic, underline }] }]
 */
export const richBlocks = (value) => {
  const html = toHtml(value);
  if (!html) return [];
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const blocks = [];
  const runsOf = (node, marks = {}, runs = []) => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        if (n.textContent) runs.push({ text: n.textContent, ...marks });
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toLowerCase();
      if (tag === "br") return runs.push({ text: "", break: true });
      if (tag === "ul" || tag === "ol") return; // nested lists are added as their own blocks
      runsOf(n, {
        bold: marks.bold || tag === "strong" || tag === "b",
        italic: marks.italic || tag === "em" || tag === "i",
        underline: marks.underline || tag === "u",
      }, runs);
    });
    return runs;
  };
  const walk = (node, level = 0) => {
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        if (n.textContent.trim()) blocks.push({ list: null, runs: [{ text: n.textContent }] });
        return;
      }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        let k = 0;
        n.childNodes.forEach((li) => {
          if (li.nodeType !== 1 || li.tagName.toLowerCase() !== "li") return;
          k += 1;
          blocks.push({ list: tag === "ul" ? "bullet" : "number", number: k, level, runs: runsOf(li) });
          li.childNodes.forEach((c) => c.nodeType === 1 && ["ul", "ol"].includes(c.tagName.toLowerCase()) && walk({ childNodes: [c] }, level + 1));
        });
      } else if (tag === "p" || tag === "li") {
        blocks.push({ list: null, runs: runsOf(n) });
      } else {
        walk(n, level);
      }
    });
  };
  walk(doc.body.firstChild);
  return blocks;
};

/** Plain text of a value (no formatting) */
export const plainText = (value) =>
  richBlocks(value)
    .map((b) => b.runs.map((r) => r.text).join(""))
    .join("\n");
