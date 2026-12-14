import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import moment from "moment";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  Grid,
  LinearProgress,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import CompareArrowsIcon from "@mui/icons-material/CompareArrows";
import { serverBaseAddress } from "../Pages/APIPage";

const API = `${serverBaseAddress}/api/ai/compare`;
const POLL_MS = 4000;

const CLASS_LABELS = {
  new_enquiry: "New enquiry",
  service_enquiry: "Service enquiry",
  slot_request: "Slot request",
  enquiry_followup: "Follow-up",
  po_or_approval: "PO / approval",
  tender_notice: "Tender",
  internal_discussion: "Internal",
  not_rfq: "Not an RFQ",
};
const VERDICTS = [
  { value: "good", label: "Good", color: "success" },
  { value: "partly", label: "Partly", color: "warning" },
  { value: "wrong", label: "Wrong", color: "error" },
];

// What is compared, field by field: [label, value from a result]
const list = (a) => (a || []).filter(Boolean);
const FIELDS = [
  ["Classification", (r) => CLASS_LABELS[r.classification] || r.classification],
  ["Summary", (r) => r.summary, { free: true }],
  ["Company", (r) => r.customer?.company_name],
  ["Contact person", (r) => r.customer?.contact_person],
  ["Contact email", (r) => r.customer?.contact_email],
  ["Contact phone", (r) => r.customer?.contact_phone],
  ["Customer reference", (r) => r.customer_reference],
  ["Deadline", (r) => r.deadline],
  ["Test window", (r) => r.requested_test_window],
  ["EUTs", (r) => list(r.eut_items).map((e) => `${e.name || "?"}${e.quantity ? ` ×${e.quantity}` : ""}${e.dimensions_as_written ? ` (${e.dimensions_as_written})` : ""}`)],
  ["Tests", (r) => list(r.tests).map((t) => `${t.test_name || "?"}${t.standard ? ` – ${t.standard}` : ""}`)],
  ["Services", (r) => list(r.services).map((v) => `${v.service_type}: ${v.request || ""}`)],
  ["Missing details", (r) => list(r.missing_fields), { free: true }],
  ["Customer asks for", (r) => list(r.requested_info), { free: true }],
  ["Asks for quote", (r) => (r.asks_for_quote ? "Yes" : "No")],
  ["Non-testing", (r) => (r.non_testing_service ? "Yes" : "No")],
  ["Urgent", (r) => (r.urgent ? "Yes" : "No")],
];

const norm = (v) =>
  (Array.isArray(v) ? v.map(norm).sort().join("|") : String(v ?? ""))
    .toLowerCase()
    .replace(/[^a-z0-9|]+/g, " ")
    .trim();

// same / differs / only one has it
const compareValues = (a, b) => {
  const x = norm(a);
  const y = norm(b);
  if (x === y) return "same";
  if (!x || !y) return "missing";
  return "differs";
};

function Value({ v }) {
  if (Array.isArray(v)) {
    if (!v.length) return <Typography variant="body2" color="text.disabled">–</Typography>;
    return (
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {v.map((x, i) => (
          <li key={i}>
            <Typography variant="body2">{x}</Typography>
          </li>
        ))}
      </Box>
    );
  }
  return v ? <Typography variant="body2">{v}</Typography> : <Typography variant="body2" color="text.disabled">–</Typography>;
}

function RunInfo({ title, run, stored }) {
  if (!run && !stored) return <Typography variant="body2" color="text.secondary">{title}: not run yet</Typography>;
  const r = run || stored;
  return (
    <Box>
      <Typography variant="subtitle2">
        {title}: {r.model || "–"}
        {!run && " (stored when the mail came in)"}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="div">
        {run?.seconds != null && `${run.seconds}s · `}
        {r.input_tokens != null && `${Number(r.input_tokens).toLocaleString("en-IN")} in / ${Number(r.output_tokens || 0).toLocaleString("en-IN")} out tokens`}
        {run?.cost_usd != null && run.engine === "claude" && ` · $${Number(run.cost_usd).toFixed(4)}`}
        {run?.engine === "local" && " · no API cost"}
      </Typography>
      {(r.notes || []).filter((n) => /NOT READ|HELD|cut/i.test(n)).map((n) => (
        <Typography key={n} variant="caption" color="warning.main" component="div">
          {n}
        </Typography>
      ))}
    </Box>
  );
}

/**
 * Administration, temporary: one stored email read by Claude and by the local
 * model side by side, to judge whether the local model is good enough.
 * Confidential emails are not listed.
 */
export default function AiCompare() {
  const [emails, setEmails] = useState([]);
  const [meta, setMeta] = useState(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState("");
  const [note, setNote] = useState("");
  const [showRaw, setShowRaw] = useState(false);
  const pollRef = useRef(null);

  const loadList = useCallback(() => {
    axios
      .get(`${API}/emails`, { params: { search } })
      .then((res) => {
        setEmails(res.data.emails);
        setMeta(res.data);
      })
      .catch((err) => setError(err.response?.data?.error || "Could not load the emails"));
  }, [search]);

  useEffect(() => {
    const t = setTimeout(loadList, 300);
    return () => clearTimeout(t);
  }, [loadList]);

  const loadDetail = useCallback((id) => {
    axios
      .get(`${API}/${id}`)
      .then((res) => {
        setDetail(res.data);
        setError("");
      })
      .catch((err) => setError(err.response?.data?.error || "Could not load the email"));
  }, []);

  useEffect(() => {
    setDetail(null);
    setShowRaw(false);
    if (selected) loadDetail(selected);
  }, [selected, loadDetail]);

  const running = detail?.runs?.some((r) => r.status === "running");
  useEffect(() => {
    clearInterval(pollRef.current);
    if (running && selected) {
      pollRef.current = setInterval(() => loadDetail(selected), POLL_MS);
    } else if (selected) {
      loadList();
    }
    return () => clearInterval(pollRef.current);
  }, [running, selected, loadDetail, loadList]);

  const latest = (engine) => detail?.runs?.find((r) => r.engine === engine) || null;
  const latestDone = (engine) => detail?.runs?.find((r) => r.engine === engine && r.status === "done") || null;
  const claudeRun = latestDone("claude");
  const localRun = latestDone("local");
  const claudeResult = claudeRun?.result || detail?.stored?.result || null;
  const localResult = localRun?.result || null;

  useEffect(() => setNote(localRun?.verdict_note || ""), [localRun?.id, localRun?.verdict_note]);

  const rows = useMemo(
    () =>
      FIELDS.map(([label, get, opts]) => {
        const a = claudeResult ? get(claudeResult) : null;
        const b = localResult ? get(localResult) : null;
        return { label, a, b, state: claudeResult && localResult ? compareValues(a, b) : null, free: opts?.free };
      }),
    [claudeResult, localResult],
  );
  const matched = rows.filter((r) => !r.free && r.state === "same").length;
  const checked = rows.filter((r) => !r.free && r.state).length;

  const start = (engine) => {
    setStarting(engine);
    axios
      .post(`${API}/${selected}/run`, { engine })
      .then(() => loadDetail(selected))
      .catch((err) => setError(err.response?.data?.error || "Could not start"))
      .finally(() => setStarting(""));
  };

  const saveVerdict = (verdict) => {
    axios
      .post(`${API}/runs/${localRun.id}/verdict`, { verdict, note })
      .then(() => {
        loadDetail(selected);
        loadList();
      })
      .catch((err) => setError(err.response?.data?.error || "Could not save"));
  };

  const scores = meta?.local_scores;
  const local = meta?.local;

  return (
    <Box sx={{ minWidth: 0, px: { xs: 0.5, sm: 0 } }}>
      <Box display="flex" alignItems="center" gap={1} flexWrap="wrap" mb={0.5}>
        <CompareArrowsIcon color="primary" />
        <Typography fontWeight={700} color="#003366" sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" } }}>
          Claude vs local model
        </Typography>
        <Chip size="small" label="temporary" variant="outlined" />
        {local && (
          <Chip
            size="small"
            color={local.online ? "success" : "default"}
            label={local.online ? `Local: ${local.model} · ${Number(local.nCtx).toLocaleString("en-IN")} ctx${local.busy ? " · busy" : ""}` : "Local model offline"}
          />
        )}
      </Box>
      <Typography variant="body2" color="text.secondary" mb={1.5}>
        Pick an email that Claude read earlier. Lab Bee shows Claude's stored answer and reads the same email with the local model. Nothing in the
        enquiries changes. Confidential emails are not listed.
        {scores && Number(scores.good) + Number(scores.partly) + Number(scores.wrong) > 0 && (
          <>
            {" "}
            Your verdicts on the local model so far: <b>{scores.good || 0} good</b>, {scores.partly || 0} partly, {scores.wrong || 0} wrong
            {scores.avg_seconds && ` · about ${Math.round(scores.avg_seconds)}s per email`}.
          </>
        )}
      </Typography>
      {local && local.online && local.nCtx < 12000 && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          The local model runs with a {local.nCtx}-token context. An average email needs about 7,000–10,000 tokens, so most emails will be cut. Restart llm-chat with a
          larger context (-c 16384) to compare fairly.
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError("")}>
          {error}
        </Alert>
      )}

      <Grid container spacing={1.5}>
        {/* Emails */}
        <Grid item xs={12} md={4}>
          <Paper variant="outlined" sx={{ p: 1 }}>
            <TextField size="small" fullWidth placeholder="Search subject or sender" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ mb: 1 }} />
            <Box sx={{ maxHeight: { xs: 260, md: "70vh" }, overflowY: "auto" }}>
              {emails.map((m) => (
                <Box
                  key={m.id}
                  onClick={() => setSelected(m.id)}
                  sx={{
                    p: 1,
                    borderRadius: 1,
                    cursor: "pointer",
                    bgcolor: (t) => (selected === m.id ? alpha(t.palette.primary.main, 0.1) : "transparent"),
                    "&:hover": { bgcolor: (t) => alpha(t.palette.primary.main, 0.05) },
                  }}
                >
                  <Typography variant="body2" fontWeight={600} noWrap>
                    {m.subject || "(no subject)"}
                  </Typography>
                  <Box display="flex" gap={0.5} alignItems="center" flexWrap="wrap">
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: 160 }}>
                      {m.from_name || m.from_address}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      · {moment(m.received_at).format("DD MMM")}
                    </Typography>
                    <Chip size="small" label={CLASS_LABELS[m.classification] || m.classification || "–"} sx={{ height: 18, fontSize: 10 }} />
                    {m.local_verdict && (
                      <Chip size="small" color={VERDICTS.find((v) => v.value === m.local_verdict)?.color} label={`local: ${m.local_verdict}`} sx={{ height: 18, fontSize: 10 }} />
                    )}
                  </Box>
                </Box>
              ))}
              {!emails.length && (
                <Typography variant="body2" color="text.secondary" p={1}>
                  No emails.
                </Typography>
              )}
            </Box>
          </Paper>
        </Grid>

        {/* Comparison */}
        <Grid item xs={12} md={8}>
          {!selected && (
            <Paper variant="outlined" sx={{ p: 3, textAlign: "center" }}>
              <Typography color="text.secondary">Choose an email on the left.</Typography>
            </Paper>
          )}
          {selected && !detail && <LinearProgress />}
          {detail && (
            <Paper variant="outlined" sx={{ p: { xs: 1, sm: 1.5 } }}>
              <Typography fontWeight={700}>{detail.email.subject}</Typography>
              <Typography variant="caption" color="text.secondary" component="div" mb={1}>
                {detail.email.from_name} &lt;{detail.email.from_address}&gt; · {moment(detail.email.received_at).format("DD MMM YYYY, HH:mm")}
                {detail.email.attachment_names.length > 0 && ` · attachments: ${detail.email.attachment_names.join(", ")}`}
              </Typography>

              <Box display="flex" gap={1} flexWrap="wrap" mb={1}>
                {(meta?.claude_enabled ? ["claude", "local"] : ["local"]).map((engine) => {
                  const r = latest(engine);
                  const busy = r?.status === "running";
                  return (
                    <Button
                      key={engine}
                      size="small"
                      variant={engine === "local" ? "contained" : "outlined"}
                      disabled={busy || !!starting || (engine === "local" && (!local?.online || local?.busy))}
                      startIcon={busy || starting === engine ? <CircularProgress size={14} color="inherit" /> : null}
                      onClick={() => start(engine)}
                    >
                      {busy
                        ? `${engine === "claude" ? "Claude" : "Local model"} reading… ${Math.max(0, moment().diff(moment(r.created_at), "seconds"))}s`
                        : engine === "claude"
                          ? claudeRun
                            ? "Analyze with Claude again"
                            : "Analyze with Claude (current prompt)"
                          : localRun
                            ? "Analyze with local model again"
                            : "Analyze with local model"}
                    </Button>
                  );
                })}
              </Box>
              {["claude", "local"].map((engine) => {
                const r = latest(engine);
                return r?.status === "error" ? (
                  <Alert key={engine} severity="error" sx={{ mb: 1, py: 0 }}>
                    {engine === "claude" ? "Claude" : "Local model"}: {r.error}
                  </Alert>
                ) : null;
              })}
              {latest("local")?.status === "running" && (
                <Alert severity="info" sx={{ mb: 1, py: 0 }}>
                  The local model reads about 35–40 tokens a second on this server, so a long email takes a few minutes. You can leave this page; the result is saved.
                </Alert>
              )}

              <Grid container spacing={1} mb={1}>
                <Grid item xs={12} sm={6}>
                  <RunInfo title="Claude" run={claudeRun} stored={detail.stored} />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <RunInfo title="Local" run={localRun} />
                </Grid>
              </Grid>

              {claudeResult && localResult && (
                <Typography variant="body2" mb={1}>
                  Exact fields matching: <b>
                    {matched} / {checked}
                  </b>{" "}
                  (summary and free-text lists are not counted; read them yourself).
                </Typography>
              )}

              <TableContainer sx={{ overflowX: "auto" }}>
                <Table size="small" sx={{ minWidth: 560 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 130 }}>Field</TableCell>
                      <TableCell>Claude</TableCell>
                      <TableCell>Local model</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow
                        key={r.label}
                        sx={{
                          bgcolor: (t) =>
                            r.state === "differs" && !r.free
                              ? alpha(t.palette.error.main, 0.06)
                              : r.state === "missing" && !r.free
                                ? alpha(t.palette.warning.main, 0.08)
                                : "transparent",
                        }}
                      >
                        <TableCell sx={{ verticalAlign: "top" }}>
                          <Typography variant="body2" fontWeight={600}>
                            {r.label}
                          </Typography>
                          {r.state && !r.free && (
                            <Typography variant="caption" color={r.state === "same" ? "success.main" : r.state === "differs" ? "error.main" : "warning.main"}>
                              {r.state === "same" ? "same" : r.state === "differs" ? "differs" : "only one"}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ verticalAlign: "top" }}>{claudeResult ? <Value v={r.a} /> : "–"}</TableCell>
                        <TableCell sx={{ verticalAlign: "top" }}>{localResult ? <Value v={r.b} /> : "–"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {localRun && (
                <Box mt={1.5}>
                  <Typography variant="subtitle2" gutterBottom>
                    Your verdict on the local model's answer
                  </Typography>
                  <Box display="flex" gap={1} flexWrap="wrap" alignItems="center">
                    <ToggleButtonGroup size="small" exclusive value={localRun.verdict || null} onChange={(e, v) => v && saveVerdict(v)}>
                      {VERDICTS.map((v) => (
                        <ToggleButton key={v.value} value={v.value} color={v.color}>
                          {v.label}
                        </ToggleButton>
                      ))}
                    </ToggleButtonGroup>
                    <TextField size="small" placeholder="Note (what it got wrong)" value={note} onChange={(e) => setNote(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
                    <Tooltip title="Save the note with the current verdict">
                      <span>
                        <Button size="small" disabled={!localRun.verdict} onClick={() => saveVerdict(localRun.verdict)}>
                          Save note
                        </Button>
                      </span>
                    </Tooltip>
                  </Box>
                </Box>
              )}

              <Button size="small" sx={{ mt: 1 }} onClick={() => setShowRaw((v) => !v)}>
                {showRaw ? "Hide" : "Show"} raw answers
              </Button>
              <Collapse in={showRaw} unmountOnExit>
                <Grid container spacing={1}>
                  {[
                    ["Claude", claudeResult],
                    ["Local", localResult],
                  ].map(([t, r]) => (
                    <Grid item xs={12} sm={6} key={t}>
                      <Typography variant="caption" fontWeight={700}>
                        {t}
                      </Typography>
                      <Box component="pre" sx={{ fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-word", bgcolor: "action.hover", p: 1, borderRadius: 1, maxHeight: 400, overflow: "auto" }}>
                        {r ? JSON.stringify(r, null, 2) : "–"}
                      </Box>
                    </Grid>
                  ))}
                </Grid>
              </Collapse>
            </Paper>
          )}
        </Grid>
      </Grid>
    </Box>
  );
}
