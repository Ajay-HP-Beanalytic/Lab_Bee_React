import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import EditIcon from "@mui/icons-material/Edit";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import DeleteIcon from "@mui/icons-material/Delete";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CancelIcon from "@mui/icons-material/Cancel";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import AddIcon from "@mui/icons-material/Add";
import { serverBaseAddress } from "../Pages/APIPage";
import { rupees, formatDateTime } from "./rfqInboxHelpers";
import StandardRefButton from "../FilesStorage/StandardRefButton";

const NABL_COLOR = { nabl: "success", non_nabl: "info" };

// NABL / Non-NABL of a line: the testing team's choice, or the suggestion (scope + chambers)
function NablChip({ nabl }) {
  if (!nabl) return null;
  const label = nabl.label || (nabl.suggested === "not_feasible" ? "Can we do it?" : "NABL?");
  const tip = (
    <>
      {nabl.by === "person" ? "Chosen by the testing team" : nabl.by === "system" ? "Suggested from the NABL scope and chambers - check" : "Choose NABL or Non-NABL"}
      {nabl.note ? ` (${nabl.note})` : ""}
      {nabl.reasons.map((r) => (
        <Box component="span" display="block" key={r} mt={0.5}>
          • {r}
        </Box>
      ))}
    </>
  );
  return (
    <Tooltip title={tip}>
      <Chip
        size="small"
        color={NABL_COLOR[nabl.status] || "warning"}
        variant={nabl.by === "person" ? "filled" : "outlined"}
        label={`${label}${nabl.by === "system" ? " (suggested)" : ""}`}
      />
    </Tooltip>
  );
}

// Can we do it: what Lab Bee's rules found (Backend enquiry/feasibilityPlan.js). A person decides.
const VERDICT = {
  can: { color: "success", label: "Can do" },
  check: { color: "warning", label: "Check" },
  cannot: { color: "error", label: "Not as asked" },
};
function VerdictChip({ feasibility: f }) {
  const look = VERDICT[f?.verdict];
  if (!look) return null; // no chamber is linked to this test type
  const partly = f.verdict === "can" && f.checks.some((c) => c.state === "unknown");
  return (
    <Chip
      size="small"
      color={partly ? "default" : look.color}
      variant={partly ? "outlined" : "filled"}
      label={f.verdict === "cannot" ? look.label : `${partly ? "Possible, details missing" : look.label}: ${f.headline}`}
    />
  );
}

const CHECK_LOOK = {
  ok: { icon: CheckCircleIcon, color: "success.main", word: "OK" },
  check: { icon: WarningAmberIcon, color: "warning.main", word: "Check" },
  no: { icon: CancelIcon, color: "error.main", word: "Not possible" },
  unknown: { icon: HelpOutlineIcon, color: "text.secondary", word: "Not known" },
  note: { icon: InfoOutlinedIcon, color: "text.secondary", word: "Note" },
};

// Every comparison with its numbers, so the tester can verify it
function WhatWasChecked({ checks }) {
  if (!checks.length) return null;
  return (
    <Table size="small" sx={{ "mt": 0.5, "& td": { py: 0.5, verticalAlign: "top" }, "& tr:last-child td": { borderBottom: "none" } }}>
      <TableBody>
        {checks.map((c) => {
          const { icon: Icon, color, word } = CHECK_LOOK[c.state] || CHECK_LOOK.note;
          return (
            <TableRow key={c.label}>
              <TableCell sx={{ width: 32, px: 0.5 }}>
                <Icon fontSize="small" sx={{ color }} titleAccess={word} />
              </TableCell>
              <TableCell sx={{ width: { xs: 110, sm: 190 }, pl: 0.5 }}>{c.label}</TableCell>
              <TableCell sx={{ overflowWrap: "anywhere" }}>{c.text}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

const fmtMin = (m) => (m == null ? "–" : m >= 120 ? `${Math.round((m / 60) * 100) / 100} h (${Math.round(m)} min)` : `${Math.round(m * 100) / 100} min`);

const sourceChip = (l) => {
  if (l.values_source === "person")
    return <Chip size="small" color="success" variant="outlined" icon={<CheckCircleIcon />} label={`Checked${l.values_by_name ? ` by ${l.values_by_name}` : ""}`} />;
  if (l.values_source === "ai") return <Chip size="small" variant="outlined" icon={<SmartToyIcon />} label="Read by AI - check" />;
  if (l.written?.length) return <Chip size="small" variant="outlined" label="Read by rules - check" />;
  return <Chip size="small" variant="outlined" label="Not read yet" />;
};

// How the hours of a line are worked out, step by step
function Working({ line }) {
  const w = line.working;
  if (!line.charged_per) return null;
  if (line.charged_per !== "hour") {
    return (
      <Typography variant="body2" color="text.secondary">
        Charged per {line.charged_per === "test" ? "test" : line.unit.toLowerCase()}: no hours. Quantity {line.qty ?? "–"}
        {line.minimum_applied ? " (minimum)" : ""}.
      </Typography>
    );
  }
  return (
    <Box>
      {w?.method_label && (
        <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
          Worked out as: {w.method_label}
        </Typography>
      )}
      {w?.steps?.length > 0 && (
        <Table size="small" sx={{ "& td": { py: 0.25, borderBottom: "none" } }}>
          <TableBody>
            {w.steps.map((s, i) => (
              <TableRow key={i}>
                <TableCell sx={{ pl: 0 }}>{s.label}</TableCell>
                <TableCell align="right">{fmtMin(s.minutes)}</TableCell>
              </TableRow>
            ))}
            {w.cycles > 1 && (
              <TableRow>
                <TableCell sx={{ pl: 0 }}>
                  One cycle {fmtMin(w.cycleMinutes)} × {w.cycles} cycles
                </TableCell>
                <TableCell />
              </TableRow>
            )}
            <TableRow>
              <TableCell sx={{ pl: 0, fontWeight: 700 }}>Total</TableCell>
              <TableCell align="right" sx={{ fontWeight: 700 }}>
                {fmtMin(w.minutes)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      )}
      {w?.billedHours != null && (
        <Typography variant="body2" mt={0.5}>
          On the quote: <b>{w.billedHours} h</b> (rounded up to whole hours{w.notes?.length ? `; ${w.notes.join("; ")}` : ""}, no buffer)
        </Typography>
      )}
      {w?.missing?.length > 0 && (
        <Alert severity="warning" sx={{ mt: 1, py: 0 }}>
          Ask the customer for: {w.missing.join(", ")}. Hours are not worked out without them.
        </Alert>
      )}
      {w?.defaults?.length > 0 && (
        <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
          Lab values used: {w.defaults.join("; ")}
        </Typography>
      )}
      {line.hours_override != null && (
        <Alert severity="info" sx={{ mt: 1, py: 0 }}>
          Hours entered by hand: {line.hours_override} h{line.hours_reason ? ` - ${line.hours_reason}` : ""}. The working above is for reference.
        </Alert>
      )}
    </Box>
  );
}

function SplitDialog({ line, onClose, onSplit }) {
  const [names, setNames] = useState(["", ""]);
  useEffect(() => {
    if (line) setNames([line.name, ""]);
  }, [line]);
  if (!line) return null;
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Split "{line.name}"</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" mb={1}>
          For a request that is several separate tests, e.g. IP67 = "IP6X dust" + "IPX7 immersion". Each part gets its own line, type and price.
        </Typography>
        {names.map((n, i) => (
          <TextField
            key={i}
            fullWidth
            size="small"
            sx={{ mt: 1 }}
            label={`Part ${i + 1}`}
            value={n}
            onChange={(e) => setNames(names.map((x, j) => (j === i ? e.target.value : x)))}
          />
        ))}
        <Button size="small" startIcon={<AddIcon />} sx={{ mt: 1 }} onClick={() => setNames([...names, ""])}>
          Another part
        </Button>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" disabled={names.filter((n) => n.trim()).length < 2} onClick={() => onSplit(names.filter((n) => n.trim()))}>
          Split
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * The tests of an enquiry: can we do it and in which chamber, each test's type, the
 * customer's values, the hours (with the working) and the price. Testers check and
 * correct them before the draft quote; changes are kept and the draft follows them.
 */
export default function TestLinesEditor({ requestId, readOnly, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState(null); // test_id
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [splitting, setSplitting] = useState(null);
  const [opened, setOpened] = useState({}); // test_id -> "What was checked" is open
  const previewTimer = useRef(null);

  const load = async () => {
    if (!requestId) return; // dialog closing
    try {
      const res = await axios.get(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines`);
      setData(res.data);
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "Failed to load the tests");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId]);

  // New tests are read by the AI by themselves: look again shortly while that is going on
  const unread = data?.lines.filter((l) => !l.values_source).length || 0;
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    if (!data?.reading || checks >= 60 || busy || editing) return;
    const t = setTimeout(() => {
      setChecks((n) => n + 1);
      load();
    }, 10000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, busy, editing]);

  const typeById = useMemo(() => new Map((data?.types || []).map((t) => [t.id, t])), [data]);

  const run = async (what, fn) => {
    setBusy(what);
    setError("");
    try {
      const res = await fn();
      if (res?.data?.lines) setData((d) => ({ ...d, lines: res.data.lines }));
      else if (Array.isArray(res?.data)) setData((d) => ({ ...d, lines: res.data }));
      onChanged?.();
      return true;
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong");
      return false;
    } finally {
      setBusy("");
    }
  };

  const startEdit = (l) => {
    setEditing(l.test_id);
    setPreview(null);
    setForm({
      test_type_id: l.test_type_id,
      values: { ...l.values },
      manual: l.hours_override != null,
      hours_override: l.hours_override ?? "",
      hours_reason: l.hours_reason || "",
      quote_qty: l.quote_qty ?? "",
      excluded: l.excluded,
      nabl_status: l.nabl?.by === "person" ? l.nabl.status : "",
      nabl_note: l.nabl?.by === "person" ? l.nabl.note || "" : "",
    });
  };

  const body = (f) => ({
    test_type_id: f.test_type_id,
    values: f.values,
    hours_override: f.manual ? f.hours_override : "",
    hours_reason: f.manual ? f.hours_reason : "",
    quote_qty: f.quote_qty,
    excluded: f.excluded,
    nabl_status: f.nabl_status,
    nabl_note: f.nabl_note,
  });

  // Live working while editing
  useEffect(() => {
    if (!editing || !form) return;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => {
      axios
        .post(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${editing}/preview`, { ...body(form), hours_reason: form.hours_reason || "-" })
        .then((res) => setPreview(res.data))
        .catch(() => {});
    }, 400);
    return () => clearTimeout(previewTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  const save = async () => {
    const done = await run("save", () => axios.put(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${editing}`, body(form)));
    if (done) {
      setEditing(null);
      setForm(null);
    }
  };

  const readAi = () => run("read", () => axios.post(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/read`, { force: unread === 0 }));
  const split = async (names) => {
    const line = splitting;
    setSplitting(null);
    await run("split", () => axios.post(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${line.test_id}/split`, { names }));
  };
  // A value Lab Bee suggests (confirmed: the customer gave it after all, so it is not "assumed" any more)
  const accept = (l, key, confirmed = false) => run("accept", () => axios.post(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${l.test_id}/accept`, { key, confirmed }));
  const leaveOut = (l) => run("save", () => axios.put(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${l.test_id}`, { excluded: true }));
  const remove = (l) => run("remove", () => axios.delete(`${serverBaseAddress}/api/enquiries/${requestId}/test-lines/${l.test_id}`));

  if (!data) return error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24} />;

  const quoted = data.lines.filter((l) => !l.excluded);
  const total = quoted.reduce((s, l) => s + (Number(l.amount) || 0), 0);
  const open = quoted.filter((l) => l.problems.length).length;
  const more = quoted.reduce((s, l) => s + (Number(l.estimate?.amount) || 0), 0);

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" mb={1.5}>
        Hours, price and whether we can do a test are worked out by rules from the values in the customer's email and our chamber, price and scope lists. A
        missing value is listed to ask the customer, or suggested for you to accept. What you change is never overwritten by the AI.
      </Typography>

      <Box display="flex" gap={1} alignItems="center" flexWrap="wrap" mb={1.5}>
        {!readOnly && (
          <Button variant="outlined" startIcon={<SmartToyIcon />} onClick={readAi} disabled={!!busy || data.reading}>
            {unread ? `Read ${unread} test(s) with AI` : "Read again with AI (not your changes)"}
          </Button>
        )}
        {busy && <CircularProgress size={20} />}
        <Typography variant="body2" sx={{ ml: "auto" }}>
          {quoted.length} test(s) to quote · <b>{rupees(total)}</b>
          {more ? ` + about ${rupees(more)} when the suggestions are accepted` : ""}
          {open ? ` · ${open} to check` : ""}
        </Typography>
      </Box>
      {data.reading && (
        <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ mb: 1.5 }}>
          The AI is reading the tests. This list updates by itself.
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError("")}>
          {error}
        </Alert>
      )}
      {data.lines.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No tests on this enquiry.
        </Typography>
      )}

      {data.lines.map((saved) => {
        const isEditing = editing === saved.test_id;
        const l = isEditing && preview ? { ...saved, ...preview } : saved;
        const type = typeById.get(isEditing ? form.test_type_id : l.test_type_id);
        const method = l.working?.method || type?.method;
        const f = l.feasibility;
        const showChecks = opened[l.test_id] ?? isEditing;
        const fields = (data.params[method] || []).filter((p) => p.key !== "start_from" && (!p.only || p.only.includes(type?.code)));
        return (
          <Paper
            key={saved.test_id}
            variant="outlined"
            sx={{ p: 1.5, mb: 1, opacity: l.excluded ? 0.6 : 1, borderColor: isEditing ? "primary.main" : l.problems.length ? "warning.light" : "divider" }}
          >
            {/* Summary row */}
            <Box display="flex" gap={1} alignItems="flex-start" flexWrap="wrap">
              <Box flex="1 1 280px" minWidth={0}>
                <Typography variant="subtitle2">
                  {l.problems.length > 0 && !l.excluded ? (
                    <WarningAmberIcon fontSize="small" color="warning" sx={{ verticalAlign: "text-bottom", mr: 0.5 }} />
                  ) : null}
                  {l.name}
                  {l.excluded && " - left out of the quote"}
                </Typography>
                {l.requested !== l.name && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    Part of "{l.requested}"
                  </Typography>
                )}
                <Box display="flex" gap={0.5} mt={0.5} flexWrap="wrap">
                  <Chip size="small" color={l.test_type_code ? "primary" : "warning"} label={l.test_type_code ? `${l.test_type_code} · ${l.test_type_name}` : "Type?"} />
                  {l.type_by === "name" && <Chip size="small" variant="outlined" label="Type matched by name - check" />}
                  {sourceChip(l)}
                  <VerdictChip feasibility={f} />
                  <NablChip nabl={l.nabl} />
                  {l.standard && <StandardRefButton variant="chip" reference={l.standard} />}
                  {l.not_feasible && (
                    <Tooltip title="Marked at the feasibility check; saved in the Future Scope register">
                      <Chip size="small" color="error" variant="outlined" label={`Can't do: ${l.not_feasible}`} />
                    </Tooltip>
                  )}
                </Box>
              </Box>
              <Box textAlign="right" minWidth={170}>
                <Typography variant="body2" color={l.estimate ? "text.secondary" : "text.primary"}>
                  {l.estimate ? `about ${l.estimate.hours} Hour${l.estimate.hours === 1 ? "" : "s"}` : l.qty != null ? `${l.qty} ${l.unit}${l.qty === 1 ? "" : "s"}` : "–"} ×{" "}
                  {l.rate != null ? rupees(l.rate) : "–"}
                </Typography>
                {l.estimate ? (
                  <Typography variant="body2" color="text.secondary">
                    about {rupees(l.estimate.amount)}, not accepted yet
                  </Typography>
                ) : (
                  <Typography variant="subtitle2">{l.amount != null ? rupees(l.amount) : "Not priced"}</Typography>
                )}
                {!readOnly && !isEditing && (
                  <Box>
                    <Tooltip title="Check / correct">
                      <IconButton size="small" onClick={() => startEdit(saved)} disabled={!!busy || !!editing}>
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Split into separate tests">
                      <IconButton size="small" onClick={() => setSplitting(saved)} disabled={!!busy || !!editing}>
                        <CallSplitIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {saved.split_from && (
                      <Tooltip title="Remove this part">
                        <IconButton size="small" onClick={() => remove(saved)} disabled={!!busy || !!editing}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                )}
              </Box>
            </Box>

            {l.repeat_of && !isEditing && !readOnly && (
              <Button size="small" variant="outlined" color="warning" sx={{ mt: 1, mr: 1, textTransform: "none" }} disabled={!!busy || !!editing} onClick={() => leaveOut(l)}>
                Same test: leave this one out
              </Button>
            )}

            {/* Values the customer did not give: accepted ones are stated on the quote */}
            {!isEditing && !l.excluded && (f?.suggestions.length > 0 || l.accepted?.length > 0) && (
              <Box display="flex" gap={1} mt={1} flexWrap="wrap" alignItems="center">
                {!readOnly &&
                  f.suggestions.map((x) => (
                    <Tooltip key={x.key} title={x.key === "hours" ? `Use ${x.why} as the chamber hours.` : `Suggested: ${x.why}. If you accept it, the quote says that it is assumed.`}>
                      <span>
                        <Button size="small" variant="outlined" startIcon={<AddIcon />} disabled={!!busy || !!editing} onClick={() => accept(l, x.key)} sx={{ textTransform: "none" }}>
                          Accept: {x.text} ({x.why})
                        </Button>
                      </span>
                    </Tooltip>
                  ))}
                {(l.accepted || []).map((x) => (
                  <Tooltip key={x.key} title={`Accepted by the testing team${x.why ? ` (${x.why})` : ""}; stated on the quote. Click the x if the customer confirmed it.`}>
                    <Chip size="small" color="info" variant="outlined" label={`Assumed: ${x.text}`} onDelete={readOnly || busy || editing ? undefined : () => accept(l, x.key, true)} />
                  </Tooltip>
                ))}
              </Box>
            )}

            {(f?.verdict || l.working?.steps?.length > 0) && !l.excluded && !isEditing && (
              <Box mt={0.5}>
                {l.working?.steps?.length > 0 && l.hours_override == null && (
                  <Typography variant="body2" color="text.secondary">
                    {l.working.steps.length > 1 && l.working.cycles > 1
                      ? `One cycle ${fmtMin(l.working.cycleMinutes)} × ${l.working.cycles} cycles`
                      : l.working.steps.map((s) => `${s.label}${l.working.steps.length > 1 ? `: ${fmtMin(s.minutes)}` : ""}`).join(" + ")}{" "}
                    = {fmtMin(l.working.minutes)}, {l.working.billedHours} h on the quote
                    {l.working.notes?.length ? ` (${l.working.notes.join("; ")})` : ""}
                  </Typography>
                )}
                {l.hours_override != null && (
                  <Typography variant="body2" color="text.secondary">
                    {l.hours_override} h entered: {l.hours_reason}
                  </Typography>
                )}
              </Box>
            )}

            {f?.verdict && !l.excluded && (
              <Box mt={0.5}>
                <Button
                  size="small"
                  color="inherit"
                  endIcon={showChecks ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                  aria-expanded={showChecks}
                  onClick={() => setOpened({ ...opened, [l.test_id]: !showChecks })}
                  sx={{ textTransform: "none", px: 0.5 }}
                >
                  What was checked
                </Button>
                {showChecks && <WhatWasChecked checks={f.checks} />}
                {showChecks && l.values_note && l.values_source === "ai" && (
                  <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                    AI remark (can be wrong): {l.values_note}
                  </Typography>
                )}
              </Box>
            )}

            {!isEditing && l.problems.length > 0 && !l.excluded && (
              <Box mt={0.5}>
                {l.problems.map((p, i) => (
                  <Typography key={i} variant="caption" color="warning.dark" display="block">
                    {p}
                  </Typography>
                ))}
              </Box>
            )}

            {/* Edit: the customer's request, the values, the working */}
            {isEditing && (
              <Grid container spacing={2} mt={0.5}>
                <Grid item xs={12} md={6}>
                  <Box sx={{ bgcolor: "action.hover", p: 1, borderRadius: 1, mb: 1.5 }}>
                    <Typography variant="caption" color="text.secondary">
                      The customer asked for
                    </Typography>
                    <Typography variant="body2">{l.requested}</Typography>
                    {l.standard && <Typography variant="body2">Standard: {l.standard}</Typography>}
                    <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
                      {l.conditions || "No conditions given"}
                    </Typography>
                    {saved.values_note && (
                      <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                        AI: {saved.values_note}
                      </Typography>
                    )}
                  </Box>
                  <Autocomplete
                    size="small"
                    options={data.types}
                    groupBy={(t) => t.department}
                    getOptionLabel={(t) => `${t.code} · ${t.name}`}
                    value={typeById.get(form.test_type_id) || null}
                    onChange={(_, t) => setForm({ ...form, test_type_id: t?.id || null })}
                    renderInput={(p) => <TextField {...p} label="Test type" />}
                  />
                  <Grid container spacing={1} mt={0.5}>
                    {fields.map((p) => (
                      <Grid item xs={6} key={p.key}>
                        <TextField
                          size="small"
                          fullWidth
                          type="number"
                          label={`${p.label}${p.unit ? ` (${p.unit})` : ""}`}
                          required={p.required}
                          value={form.values[p.key] ?? ""}
                          onChange={(e) => setForm({ ...form, values: { ...form.values, [p.key]: e.target.value } })}
                        />
                      </Grid>
                    ))}
                    {method === "cycling" && (
                      <Grid item xs={6}>
                        <FormControl size="small" fullWidth>
                          <InputLabel>Start from</InputLabel>
                          <Select
                            label="Start from"
                            value={form.values.start_from || ""}
                            onChange={(e) => setForm({ ...form, values: { ...form.values, start_from: e.target.value } })}
                          >
                            <MenuItem value="">Not stated</MenuItem>
                            <MenuItem value="high">High temperature</MenuItem>
                            <MenuItem value="low">Low temperature</MenuItem>
                          </Select>
                        </FormControl>
                      </Grid>
                    )}
                    {l.charged_per && l.charged_per !== "hour" && (
                      <Grid item xs={6}>
                        <TextField
                          size="small"
                          fullWidth
                          type="number"
                          label={`Quantity (${l.unit.toLowerCase()}s)`}
                          value={form.quote_qty}
                          onChange={(e) => setForm({ ...form, quote_qty: e.target.value })}
                        />
                      </Grid>
                    )}
                  </Grid>
                  {l.charged_per === "hour" && (
                    <Box mt={1}>
                      <FormControlLabel
                        control={<Checkbox size="small" checked={form.manual} onChange={(e) => setForm({ ...form, manual: e.target.checked })} />}
                        label={<Typography variant="body2">Enter the hours myself</Typography>}
                      />
                      {form.manual && (
                        <Grid container spacing={1}>
                          <Grid item xs={4}>
                            <TextField size="small" fullWidth type="number" label="Hours" value={form.hours_override} onChange={(e) => setForm({ ...form, hours_override: e.target.value })} />
                          </Grid>
                          <Grid item xs={8}>
                            <TextField
                              size="small"
                              fullWidth
                              required
                              label="Why (e.g. confirmed with the customer)"
                              value={form.hours_reason}
                              onChange={(e) => setForm({ ...form, hours_reason: e.target.value })}
                            />
                          </Grid>
                        </Grid>
                      )}
                    </Box>
                  )}
                  {l.nabl && (
                    <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 1, mt: 1 }}>
                      <Typography variant="caption" color="text.secondary">
                        NABL or Non-NABL - suggested: {l.nabl.suggested === "nabl" ? "NABL" : l.nabl.suggested === "non_nabl" ? "Non-NABL" : l.nabl.suggested === "not_feasible" ? "can't be done in our chambers" : "check"}
                      </Typography>
                      {l.nabl.reasons.map((r) => (
                        <Typography key={r} variant="body2" sx={{ fontSize: 13 }}>
                          • {r}
                        </Typography>
                      ))}
                      <Box display="flex" gap={1} mt={1} flexWrap="wrap">
                        <FormControl size="small" sx={{ minWidth: 200 }}>
                          <InputLabel>Quote as</InputLabel>
                          <Select label="Quote as" value={form.nabl_status} onChange={(e) => setForm({ ...form, nabl_status: e.target.value })}>
                            <MenuItem value="">
                              {["nabl", "non_nabl"].includes(l.nabl.suggested) ? `As suggested (${l.nabl.suggested === "nabl" ? "NABL" : "Non-NABL"})` : "Not decided"}
                            </MenuItem>
                            <MenuItem value="nabl">NABL</MenuItem>
                            <MenuItem value="non_nabl">Non-NABL</MenuItem>
                          </Select>
                        </FormControl>
                        {form.nabl_status && (
                          <TextField
                            size="small"
                            sx={{ flex: 1, minWidth: 180 }}
                            label="Why (optional)"
                            placeholder="e.g. customer accepts Non-NABL"
                            value={form.nabl_note}
                            onChange={(e) => setForm({ ...form, nabl_note: e.target.value })}
                          />
                        )}
                      </Box>
                      {form.nabl_status === "non_nabl" && (
                        <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                          The quotation will say "(Non-NABL)" for this test, and the report is issued without the NABL logo.
                        </Typography>
                      )}
                    </Box>
                  )}
                  <FormControlLabel
                    control={<Checkbox size="small" checked={form.excluded} onChange={(e) => setForm({ ...form, excluded: e.target.checked })} />}
                    label={<Typography variant="body2">Leave out of the quote</Typography>}
                  />
                </Grid>
                <Grid item xs={12} md={6}>
                  <Typography variant="caption" color="text.secondary">
                    How the hours are worked out {preview ? "(with your changes, not saved yet)" : ""}
                  </Typography>
                  <Working line={l} />
                  {l.problems.length > 0 && (
                    <Box mt={1}>
                      {l.problems.map((p, i) => (
                        <Typography key={i} variant="caption" color="warning.dark" display="block">
                          {p}
                        </Typography>
                      ))}
                    </Box>
                  )}
                </Grid>
                <Grid item xs={12} display="flex" gap={1} justifyContent="flex-end">
                  <Button
                    color="inherit"
                    onClick={() => {
                      setEditing(null);
                      setForm(null);
                    }}
                    disabled={busy === "save"}
                  >
                    Cancel
                  </Button>
                  <Button variant="contained" onClick={save} disabled={busy === "save"}>
                    Save
                  </Button>
                </Grid>
              </Grid>
            )}

            {!isEditing && l.values_at && l.values_source === "person" && (
              <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>
                Checked {formatDateTime(l.values_at)}
                {l.hours_override != null ? ` · hours entered by hand: ${l.hours_reason}` : ""}
              </Typography>
            )}
          </Paper>
        );
      })}

      <SplitDialog line={splitting} onClose={() => setSplitting(null)} onSplit={split} />
    </Box>
  );
}
