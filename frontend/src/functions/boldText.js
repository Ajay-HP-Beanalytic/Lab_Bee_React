// Bold text in plain-text boxes: words between ** and ** are bold.
// "No damage. **Crack seen on the lid.**" -> "No damage. " + bold "Crack seen on the lid."
// Stored as plain text, so old values and other screens keep working.

/** [{ text, bold }] pieces of a value with **bold** marks (an unmatched ** stays as text) */
export const boldParts = (value) => {
  const text = String(value ?? "");
  const parts = [];
  const re = /\*\*([\s\S]+?)\*\*/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1], bold: true });
    last = re.lastIndex;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts;
};

/** The text without the ** marks */
export const stripBold = (value) =>
  boldParts(value)
    .map((p) => p.text)
    .join("");
