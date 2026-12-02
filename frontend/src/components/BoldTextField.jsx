import { useRef } from "react";
import { IconButton, InputAdornment, TextField, Tooltip } from "@mui/material";
import FormatBoldIcon from "@mui/icons-material/FormatBold";
import { boldParts } from "../functions/boldText";

// Words between ** and ** are bold (see functions/boldText.js)

/** Shows a value with its **bold** parts in bold (line breaks kept) */
export function BoldText({ value }) {
  return (
    <span style={{ whiteSpace: "pre-wrap" }}>
      {boldParts(value).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
    </span>
  );
}

/**
 * A TextField with a "B" button: select words and press it to make them bold
 * (wraps them in ** **; pressing it on bold words takes the bold away).
 * Takes the TextField props; onChange gets an event-like { target: { value } }.
 */
export default function BoldTextField({ value, onChange, disabled, helperText, InputProps, ...props }) {
  const inputRef = useRef(null);
  const text = String(value ?? "");

  const toggleBold = () => {
    const el = inputRef.current;
    if (!el) return;
    let start = el.selectionStart ?? 0;
    let end = el.selectionEnd ?? 0;
    // leave spaces outside the marks ("** word **" is not bold in Word)
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    let next;
    let caretFrom;
    let caretTo;
    if (start === end) {
      // nothing selected: add empty marks to type between
      next = `${text.slice(0, start)}****${text.slice(start)}`;
      caretFrom = caretTo = start + 2;
    } else if (text.slice(start - 2, start) === "**" && text.slice(end, end + 2) === "**") {
      // already bold: take the marks away
      next = `${text.slice(0, start - 2)}${text.slice(start, end)}${text.slice(end + 2)}`;
      caretFrom = start - 2;
      caretTo = end - 2;
    } else {
      const inner = text.slice(start, end).replace(/\*\*/g, "");
      next = `${text.slice(0, start)}**${inner}**${text.slice(end)}`;
      caretFrom = start + 2;
      caretTo = start + 2 + inner.length;
    }
    onChange({ target: { value: next } });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caretFrom, caretTo);
    });
  };

  return (
    <TextField
      {...props}
      value={text}
      onChange={onChange}
      disabled={disabled}
      inputRef={inputRef}
      helperText={helperText ?? "Select words and press B to make them bold (shown as **bold**)"}
      InputProps={{
        ...InputProps,
        endAdornment: (
          <InputAdornment position="end" sx={{ alignSelf: "flex-start", mt: 1 }}>
            <Tooltip title="Bold: select words, then press">
              <span>
                <IconButton
                  size="small"
                  disabled={disabled}
                  onMouseDown={(e) => e.preventDefault() /* keep the selection */}
                  onClick={toggleBold}
                  aria-label="Bold"
                >
                  <FormatBoldIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </InputAdornment>
        ),
      }}
    />
  );
}
