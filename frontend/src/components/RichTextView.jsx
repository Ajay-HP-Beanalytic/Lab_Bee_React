import { Box } from "@mui/material";
import { toHtml } from "../functions/richText";

/** Shows formatted text (observations) read-only; plain text and **bold** work too */
export default function RichTextView({ value, empty = "–", sx }) {
  const html = toHtml(value);
  if (!html) return <span>{empty}</span>;
  return (
    <Box
      component="span"
      sx={{
        display: "block",
        "& p": { m: 0 },
        "& ul, & ol": { my: 0.25, pl: 3 },
        ...sx,
      }}
      // toHtml cleans it with DOMPurify: only p, br, strong, em, u and lists, no attributes
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
