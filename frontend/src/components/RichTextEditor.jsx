import { useEffect } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { Box, Divider, FormHelperText, IconButton, Tooltip, Typography } from "@mui/material";
import FormatBoldIcon from "@mui/icons-material/FormatBold";
import FormatItalicIcon from "@mui/icons-material/FormatItalic";
import FormatUnderlinedIcon from "@mui/icons-material/FormatUnderlined";
import FormatListBulletedIcon from "@mui/icons-material/FormatListBulleted";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import FormatClearIcon from "@mui/icons-material/FormatClear";
import { sanitizeRichHtml, toHtml } from "../functions/richText";

/**
 * Text box with formatting (TipTap): bold, italic, underline, bullet and numbered lists.
 * value / onChange(html) hold the HTML ("" when empty). Older plain-text values (and
 * **bold** marks) are shown formatted and saved as HTML on the next change.
 * Keyboard: Ctrl+B, Ctrl+I, Ctrl+U.
 */
export default function RichTextEditor({ label, value, onChange, disabled = false, minHeight = 96, helperText, compact = false }) {
  const editor = useEditor({
    extensions: [
      // only what the report can print
      StarterKit.configure({ heading: false, code: false, codeBlock: false, blockquote: false, horizontalRule: false, strike: false }),
      Underline,
    ],
    content: toHtml(value),
    editable: !disabled,
    onUpdate: ({ editor: e }) => onChange?.(e.isEmpty ? "" : sanitizeRichHtml(e.getHTML())),
  });

  // value changed from outside (job card loaded, form reset): show it
  useEffect(() => {
    if (!editor) return;
    const html = toHtml(value);
    const now = editor.isEmpty ? "" : sanitizeRichHtml(editor.getHTML()); // same form as onChange gives
    if (html !== now) editor.commands.setContent(html || "", false);
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  const btn = (title, Icon, active, run) => (
    <Tooltip title={title}>
      <span>
        <IconButton
          size="small"
          disabled={disabled || !editor}
          color={active ? "primary" : "default"}
          onMouseDown={(e) => e.preventDefault() /* keep the selection */}
          onClick={run}
          sx={{ borderRadius: 1, ...(active && { bgcolor: "action.selected" }) }}
          aria-label={title}
        >
          <Icon fontSize="small" />
        </IconButton>
      </span>
    </Tooltip>
  );
  const chain = () => editor.chain().focus();

  return (
    <Box sx={{ width: "100%", mb: compact ? 0 : 1 }}>
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5, ml: 0.25 }}>
          {label}
        </Typography>
      )}
      <Box
        sx={{
          border: "1px solid",
          borderColor: "rgba(0,0,0,0.23)",
          borderRadius: 1,
          bgcolor: disabled ? "action.hover" : "background.paper",
          "&:hover": { borderColor: disabled ? undefined : "text.primary" },
          "&:focus-within": { borderColor: "primary.main", boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}` },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.25, px: 0.5, py: 0.25 }}>
          {btn("Bold (Ctrl+B)", FormatBoldIcon, editor?.isActive("bold"), () => chain().toggleBold().run())}
          {btn("Italic (Ctrl+I)", FormatItalicIcon, editor?.isActive("italic"), () => chain().toggleItalic().run())}
          {btn("Underline (Ctrl+U)", FormatUnderlinedIcon, editor?.isActive("underline"), () => chain().toggleUnderline().run())}
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          {btn("Bullet list", FormatListBulletedIcon, editor?.isActive("bulletList"), () => chain().toggleBulletList().run())}
          {btn("Numbered list", FormatListNumberedIcon, editor?.isActive("orderedList"), () => chain().toggleOrderedList().run())}
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          {btn("Clear formatting", FormatClearIcon, false, () => chain().unsetAllMarks().clearNodes().run())}
        </Box>
        <Divider />
        <Box
          sx={{
            px: 1.5,
            py: 1,
            cursor: disabled ? "default" : "text",
            "& .ProseMirror": { minHeight, outline: "none", fontSize: "0.95rem", lineHeight: 1.5 },
            "& .ProseMirror p": { my: 0.25 },
            "& .ProseMirror ul, & .ProseMirror ol": { my: 0.25, pl: 3 },
          }}
          onClick={() => !disabled && editor?.commands.focus()}
        >
          <EditorContent editor={editor} />
        </Box>
      </Box>
      {helperText && <FormHelperText sx={{ ml: 1.5 }}>{helperText}</FormHelperText>}
    </Box>
  );
}
