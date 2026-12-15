import { forwardRef } from "react";
import {
  Avatar,
  Box,
  Chip,
  Dialog,
  DialogTitle,
  Grid,
  IconButton,
  Paper,
  Slide,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";

// The look of the full-screen preview windows (the TS1 job card preview's look), shared by
// the TS2 job card preview and the quotation preview.

export const BRAND = "#003366";
export const sectionSx = {
  p: { xs: 1.5, sm: 2 },
  mt: 2,
  borderRadius: 2,
  border: "1px solid",
  borderColor: "divider",
  boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
  overflowX: "auto",
  bgcolor: "background.paper",
};
export const sectionTitleSx = { fontWeight: 700, color: BRAND, fontSize: "1.05rem", mb: 1.5, display: "flex", alignItems: "center", gap: 1 };
export const tableSx = {
  "minWidth": "100%",
  "& thead th": { background: "linear-gradient(90deg, #003366 0%, #006699 100%)", color: "white", fontWeight: 600, whiteSpace: "nowrap" },
  "& tbody tr:nth-of-type(even)": { bgcolor: "rgba(0, 51, 102, 0.03)" },
  "& tbody tr:hover": { bgcolor: "rgba(0, 102, 153, 0.07)" },
  "& td": { borderColor: "rgba(0,0,0,0.06)" },
};
const headerChipSx = { color: "white", bgcolor: "rgba(255,255,255,0.15)" };

export const isBlank = (v) =>
  v === null || v === undefined || (typeof v === "string" && (!v.trim() || v.trim() === "undefined" || v.trim() === "null"));

const Transition = forwardRef(function Transition(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

/**
 * A group of label / value details in a card. items: [{label, value}]; wide: full width.
 */
export function DetailCard({ title, icon, items, wide = false }) {
  if (!items.length) return null;
  return (
    <Grid item xs={12} md={wide ? 12 : 4}>
      <Paper sx={{ ...sectionSx, mt: 0, height: "100%" }}>
        <Typography sx={sectionTitleSx}>
          <Avatar sx={{ width: 28, height: 28, bgcolor: "rgba(0,51,102,0.08)", color: BRAND }}>{icon}</Avatar>
          {title}
        </Typography>
        <Stack spacing={1.25}>
          {items.map((d, i) => (
            <Box key={i}>
              <Typography variant="caption" color="text.secondary" sx={{ textTransform: "uppercase", letterSpacing: 0.4, fontWeight: 600 }}>
                {d.label}
              </Typography>
              <Typography component="div" variant="body2" sx={{ fontWeight: 500, wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
                {isBlank(d.value) ? <span style={{ color: "#9e9e9e" }}>–</span> : d.value}
              </Typography>
            </Box>
          ))}
        </Stack>
      </Paper>
    </Grid>
  );
}

/**
 * A titled table. headers: column names; rows: arrays of cell contents; footer: optional node under it.
 */
export function SectionTable({ title, icon, headers, rows, footer = null }) {
  if (!rows.length) return null;
  return (
    <Paper sx={sectionSx}>
      <Typography sx={sectionTitleSx}>
        {icon}
        {title}
        <Chip size="small" label={rows.length} sx={{ height: 20, fontWeight: 700 }} />
      </Typography>
      <Table size="small" sx={tableSx}>
        <TableHead>
          <TableRow>
            {headers.map((h) => (
              <TableCell key={h}>{h}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((cells, i) => (
            <TableRow key={i}>
              {cells.map((c, j) => (
                <TableCell key={j}>{isBlank(c) ? "–" : c}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {footer}
    </Paper>
  );
}

/**
 * The full-screen preview window: a coloured header (overline, title, subtitle and chips),
 * the content, and a bar of buttons that stays at the bottom.
 * chips: [{label, color?, icon?}] (with color: a status chip; without: a light chip)
 */
export function PreviewDialog({ open, onClose, overline, title, subtitle, headerIcon, chips = [], actions, children }) {
  return (
    <Dialog fullScreen open={open} onClose={onClose} TransitionComponent={Transition} scroll="body" PaperProps={{ sx: { bgcolor: "#f4f6fa" } }}>
      <DialogTitle
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 3,
          p: 0,
          color: "white",
          background: "linear-gradient(120deg, #002244 0%, #003366 45%, #006699 100%)",
          boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
        }}
      >
        <Box sx={{ px: { xs: 2, sm: 3 }, py: { xs: 1.5, sm: 2 }, pr: 7 }}>
          <Stack direction="row" alignItems="center" spacing={1.5}>
            {headerIcon && <Avatar sx={{ bgcolor: "rgba(255,255,255,0.15)", width: 44, height: 44, display: { xs: "none", sm: "flex" } }}>{headerIcon}</Avatar>}
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="overline" sx={{ opacity: 0.75, lineHeight: 1.2 }}>
                {overline}
              </Typography>
              <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2, wordBreak: "break-all" }}>
                {title}
              </Typography>
              {subtitle && (
                <Typography variant="body2" sx={{ opacity: 0.85 }} noWrap>
                  {subtitle}
                </Typography>
              )}
            </Box>
          </Stack>
          {chips.length > 0 && (
            <Stack direction="row" spacing={1} sx={{ mt: 1.25, flexWrap: "wrap", rowGap: 1 }}>
              {chips.map((c, i) =>
                c.color ? (
                  <Chip key={i} size="small" color={c.color} label={c.label} sx={{ fontWeight: 700 }} />
                ) : (
                  <Chip key={i} size="small" icon={c.icon} label={c.label} sx={{ ...headerChipSx, "& .MuiChip-icon": { color: "white" } }} />
                ),
              )}
            </Stack>
          )}
        </Box>
        <IconButton
          aria-label="close"
          onClick={onClose}
          sx={{ position: "absolute", right: 12, top: 12, color: "white", bgcolor: "rgba(255,255,255,0.12)", "&:hover": { bgcolor: "rgba(255,255,255,0.25)" } }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <Box sx={{ px: { xs: 1, sm: 3 }, pt: 2, pb: 3, maxWidth: 1600, mx: "auto" }}>{children}</Box>

      <Box
        sx={{
          position: "sticky",
          bottom: 0,
          zIndex: 3,
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 0.5,
          pt: 1.25,
          px: 1,
          bgcolor: "rgba(255,255,255,0.92)",
          backdropFilter: "blur(6px)",
          borderTop: "1px solid",
          borderColor: "divider",
          boxShadow: "0 -2px 10px rgba(0,0,0,0.06)",
        }}
      >
        {actions}
      </Box>
    </Dialog>
  );
}

// Buttons of the bottom bar, in the TS1 preview's styles
export const primaryButtonSx = { borderRadius: 3, mx: 0.5, mb: 1, bgcolor: BRAND, "&:hover": { bgcolor: "#002244" } };
export const outlinedButtonSx = { borderRadius: 3, mx: 0.5, mb: 1, color: BRAND, borderColor: BRAND };
export const textButtonSx = { borderRadius: 3, mx: 0.5, mb: 1, color: "text.secondary" };
