import { useEffect, useState } from "react";
import dayjs from "dayjs";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import EditNoteIcon from "@mui/icons-material/EditNote";
import { toast } from "react-toastify";
import {
  ASKED_BY_TEXT,
  amendedNumber,
  cancelAmendment,
  downloadReportFile,
  errorText,
  fmt,
  loadAmendOptions,
  startAmendment,
  updateAmendment,
} from "./reportWorkflow";

// Amendments of issued TS1 reports: the same report number with -A1, -A2 ... (149-A1/2611/HT/MISTRAL),
// the same ULR, no review; the amended draft goes to the customer, then the amended final replaces
// the earlier issue on the same customer link. Page 1 keeps the original issue date and gets the
// table of amendments under the signatures.

const EMPTY = { reason: "", pages: "", askedBy: "customer" };

/** Reason, page numbers and who asked for it */
function AmendFields({ value, onChange, missing = false }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <Grid container spacing={1.5}>
      <Grid item xs={12}>
        <TextField
          fullWidth
          size="small"
          required
          multiline
          minRows={2}
          label="Reason for the amendment"
          placeholder="e.g. Customer address corrected; sample serial number corrected"
          value={value.reason}
          onChange={set("reason")}
          error={missing && !value.reason.trim()}
          helperText="Printed in the table of amendments on page 1"
        />
      </Grid>
      <Grid item xs={12} sm={6}>
        <TextField
          fullWidth
          size="small"
          label="Page No(s). changed"
          placeholder="e.g. 1, 3"
          value={value.pages}
          onChange={set("pages")}
          helperText="Can be filled in later, once the corrected report is ready"
        />
      </Grid>
      <Grid item xs={12} sm={6}>
        <TextField select fullWidth size="small" label="Asked for by" value={value.askedBy} onChange={set("askedBy")}>
          {Object.entries(ASKED_BY_TEXT).map(([k, t]) => (
            <MenuItem key={k} value={k}>
              {t}
            </MenuItem>
          ))}
        </TextField>
      </Grid>
    </Grid>
  );
}

// The report's first issue (the original) and the next amendment number
const originalOf = (report) => {
  const first = [...(report.issues || [])].sort((a, b) => a.version - b.version)[0];
  return report.amendments?.[0]?.originalNumber || first?.reportNumber || report.reportNumber || "";
};
const nextNoOf = (report) => 1 + Math.max(0, ...(report.amendments || []).filter((a) => a.status !== "cancelled").map((a) => a.no));

/** "Amend the report" on an issued final (reports team) */
export function StartAmendment({ report, onDone, onEditInBuilder }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(EMPTY);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const original = originalOf(report);
  const number = amendedNumber(original, nextNoOf(report));

  // then: "builder" opens the report builder, "word" downloads the amended Word draft to edit
  const start = async (then) => {
    if (!value.reason.trim()) {
      setMissing(true);
      toast.warning("Give the reason for the amendment");
      return;
    }
    setBusy(true);
    try {
      const r = await startAmendment(report.testDetailId, { ...value, reason: value.reason.trim(), pages: value.pages.trim() });
      toast.success(`Amendment started: the report is now ${number}.`, { autoClose: 6000 });
      if (r.draft?.error) toast.warning(r.draft.error, { autoClose: 9000 });
      if (r.draft?.warnings?.length) toast.warning(`Amended draft: ${r.draft.warnings.join(" · ")}`, { autoClose: 12000 });
      setOpen(false);
      setValue(EMPTY);
      onDone?.();
      if (then === "builder") onEditInBuilder?.(report);
      if (then === "word") {
        if (r.draft?.fileId) {
          await downloadReportFile({ id: r.draft.fileId, fileName: `${number.replace(/[\\/:*?"<>|]+/g, "_")}_DRAFT.docx` });
          toast.info("Edit the downloaded Word, then upload it under Amendment.", { autoClose: 8000 });
        } else {
          toast.info("This report has no Word version in Lab Bee: upload the corrected Word under Amendment.", { autoClose: 8000 });
        }
      }
    } catch (err) {
      toast.error(errorText(err), { autoClose: 9000 });
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button size="small" variant="outlined" startIcon={<EditNoteIcon />} onClick={() => setOpen(true)}>
        Amend the report
      </Button>
    );
  }
  return (
    <Paper variant="outlined" sx={{ p: 1.5, my: 1, borderColor: "warning.main" }}>
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
        Amend the issued report
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        It becomes <b>{number}</b>
        {report.ulrNumber ? ` with the same ULR ${report.ulrNumber}` : ""}. The amended draft goes to the customer (no review); once they
        approve it, the amended final replaces the current issue on the same customer link. The current final stays valid until then.
      </Typography>
      <AmendFields value={value} onChange={setValue} missing={missing} />
      <Typography variant="body2" sx={{ mt: 1.5, mb: 0.5 }}>
        Start A{nextNoOf(report)} and edit the report:
      </Typography>
      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
        {onEditInBuilder && (
          <Button size="small" variant="contained" color="warning" disabled={busy} onClick={() => start("builder")}>
            {busy ? "Starting..." : "In the report builder"}
          </Button>
        )}
        <Button size="small" variant={onEditInBuilder ? "outlined" : "contained"} color="warning" disabled={busy} onClick={() => start("word")}>
          {busy ? "Starting..." : "In Word (download the draft)"}
        </Button>
        <Button size="small" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </Stack>
    </Paper>
  );
}

/** The amendment being made: its numbers, reason / pages (editable) and Cancel */
export function AmendmentBox({ report, me, onChanged }) {
  const a = report.amending;
  const [value, setValue] = useState({ reason: a.reason, pages: a.pages || "", askedBy: a.askedBy || "customer" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValue({ reason: a.reason, pages: a.pages || "", askedBy: a.askedBy || "customer" });
  }, [a.id, a.reason, a.pages, a.askedBy]);
  const dirty = value.reason !== a.reason || value.pages !== (a.pages || "") || value.askedBy !== (a.askedBy || "customer");
  const canEdit = !!me?.inReportsTeam;

  const save = async () => {
    setBusy(true);
    try {
      await updateAmendment(report.testDetailId, { ...value, reason: value.reason.trim(), pages: value.pages.trim() });
      toast.success("Amendment details saved. The final prints them; to see them in the draft, generate it again or upload the Word again.", { autoClose: 8000 });
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    const why = window.prompt(
      `Cancel amendment A${a.no}? The report goes back to ${a.previousNumber || a.originalNumber || "its issued final"} as it was issued. Reason (optional):`,
      ""
    );
    if (why === null) return;
    setBusy(true);
    try {
      const r = await cancelAmendment(report.testDetailId, why.trim());
      toast.success(r.removed ? "Amendment cancelled" : "Amendment cancelled: the report is back to its issued final");
      onChanged?.();
    } catch (err) {
      toast.error(errorText(err), { autoClose: 9000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: 1.5, my: 1, borderColor: "warning.main", bgcolor: "#fffaf0" }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5, flexWrap: "wrap", rowGap: 0.5 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>
          Amendment A{a.no}: {a.reportNumber}
        </Typography>
        <Chip size="small" color="warning" label="Being amended" />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Amends {a.originalNumber}
        {a.originalIssueDate ? ` (original issue ${fmt(a.originalIssueDate)})` : ""}
        {a.ulrNumber ? ` · same ULR ${a.ulrNumber}` : ""}
        {a.fromOutside ? " · issued before Lab Bee" : ""} · started by {a.createdBy || "-"}, {fmt(a.createdAt, true)}
      </Typography>
      {canEdit ? (
        <>
          <AmendFields value={value} onChange={setValue} missing={!value.reason.trim()} />
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <Button size="small" variant="contained" disabled={busy || !dirty || !value.reason.trim()} onClick={save}>
              Save
            </Button>
            <Box sx={{ flex: 1 }} />
            <Button size="small" color="error" disabled={busy} onClick={cancel}>
              Cancel the amendment
            </Button>
          </Stack>
        </>
      ) : (
        <Typography variant="body2">
          <b>Reason:</b> {a.reason}
          {a.pages ? ` · Page No(s). ${a.pages}` : ""} · asked by {ASKED_BY_TEXT[a.askedBy] || a.askedBy}
        </Typography>
      )}
      <AmendmentList amendments={(report.amendments || []).filter((x) => x.status === "issued")} title="Earlier amendments" />
    </Paper>
  );
}

/** The amendments issued (in the Final report part of the panel) */
export function AmendmentList({ amendments, title = "Amendments" }) {
  if (!amendments?.length) return null;
  return (
    <Box sx={{ mt: 1 }}>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {amendments.map((x) => (
        <Typography key={x.id} variant="body2" sx={{ pl: 1 }}>
          A{x.no} · {x.reportNumber} · {x.amendmentDate ? fmt(x.amendmentDate) : "not issued yet"} · {x.reason}
          {x.pages ? ` (page ${x.pages})` : ""}
        </Typography>
      ))}
    </Box>
  );
}

/**
 * "Amend an older report" (Reports page): a report issued before Lab Bee, or any issued one found
 * by its job card. The team types the original number, issue date and ULR when Lab Bee doesn't
 * have the issue.
 */
export function AmendOlderDialog({ open, onClose, onStarted }) {
  const [jcNumber, setJcNumber] = useState("");
  const [found, setFound] = useState(null);
  const [loading, setLoading] = useState(false);
  const [testId, setTestId] = useState(null);
  const [value, setValue] = useState(EMPTY);
  const [orig, setOrig] = useState({ number: "", date: "", type: "NABL", ulr: "", amendNo: "1" });
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFound(null);
    setTestId(null);
    setValue(EMPTY);
    setMissing(false);
  }, [open]);

  const test = found?.tests.find((t) => t.id === testId) || null;
  const inLabBee = !!test?.report?.issuedInLabBee;
  useEffect(() => {
    if (!test) return;
    const n = String(test.report?.reportNumber || test.reportNumber || "");
    const m = n.match(/-A(\d+)(?=\/|$)/i);
    setOrig((o) => ({
      ...o,
      number: n.replace(/-A\d+(?=\/|$)/i, ""),
      type: test.report?.reportType || o.type,
      amendNo: m ? String(Number(m[1]) + 1) : "1",
    }));
  }, [test]);

  const find = async () => {
    if (!jcNumber.trim()) return;
    setLoading(true);
    setFound(null);
    setTestId(null);
    try {
      setFound(await loadAmendOptions(jcNumber.trim()));
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const blockedWhy = !test
    ? ""
    : test.report?.amending
      ? "This report is already being amended. Open it from the Reports list."
      : test.report?.withdrawn
        ? "The final of this report was withdrawn: prepare it again instead."
        : test.report && !inLabBee && test.report.stage !== "final_issued" && test.report.stage !== "accepted"
          ? `Lab Bee has this report as "${test.report.stageText}" (no final issued here). Only start an amendment if its final was issued outside Lab Bee.`
          : "";
  const hardBlocked = !!(test?.report?.amending || test?.report?.withdrawn);

  const start = async () => {
    setMissing(true);
    if (!value.reason.trim()) return toast.warning("Give the reason for the amendment");
    if (!inLabBee) {
      if (!orig.number.trim()) return toast.warning("Type the original report number");
      if (!orig.date) return toast.warning("Give the original issue date");
      if (orig.type === "NABL" && !orig.ulr.trim()) return toast.warning("Type the ULR number of the NABL report");
    }
    setBusy(true);
    try {
      const r = await startAmendment(test.id, {
        reason: value.reason.trim(),
        pages: value.pages.trim(),
        askedBy: value.askedBy,
        ...(inLabBee
          ? {}
          : {
              originalNumber: orig.number.trim(),
              originalIssueDate: orig.date,
              reportType: orig.type,
              ulrNumber: orig.type === "NABL" ? orig.ulr.trim() : "",
              amendNo: orig.amendNo,
            }),
      });
      toast.success(`Amendment started: ${r.amendment?.reportNumber}. Correct the report and send the amended draft to the customer.`, {
        autoClose: 8000,
      });
      onStarted?.(r.testDetailId, found.jcNumber);
    } catch (err) {
      toast.error(errorText(err), { autoClose: 9000 });
    } finally {
      setBusy(false);
    }
  };

  const preview = inLabBee ? null : orig.number.trim() ? amendedNumber(orig.number, Math.max(1, parseInt(orig.amendNo) || 1)) : "";

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Amend an issued report</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          For a report issued before Lab Bee (or any issued report, found by its job card). The amended report gets the same number with
          -A1, -A2 ... and the same ULR; its draft goes to the customer, then the amended final is issued.
        </Typography>
        <Stack direction="row" spacing={1}>
          <TextField
            size="small"
            fullWidth
            label="Job card number"
            value={jcNumber}
            onChange={(e) => setJcNumber(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && find()}
          />
          <Button variant="outlined" disabled={loading || !jcNumber.trim()} onClick={find}>
            {loading ? "Finding..." : "Find"}
          </Button>
        </Stack>
        {found && (
          <>
            <Typography variant="body2" sx={{ mt: 1.5, mb: 0.5 }}>
              {found.company || "-"}: pick the test of the report
            </Typography>
            <List dense sx={{ border: 1, borderColor: "divider", borderRadius: 1, maxHeight: 220, overflow: "auto" }}>
              {found.tests.map((t) => (
                <ListItemButton key={t.id} selected={t.id === testId} onClick={() => setTestId(t.id)}>
                  <ListItemText
                    primary={`${t.testName || "Test"}${t.reportNumber ? ` · ${t.reportNumber}` : ""}`}
                    secondary={[
                      t.report ? `Lab Bee: ${t.report.stageText}${t.report.issuedInLabBee ? " (issued here)" : ""}` : "No report in Lab Bee",
                      t.reportStatus,
                      t.endDate ? `ended ${fmt(t.endDate)}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                </ListItemButton>
              ))}
            </List>
          </>
        )}
        {test && (
          <Box sx={{ mt: 2 }}>
            {blockedWhy && (
              <Alert severity={hardBlocked ? "error" : "warning"} sx={{ mb: 1.5 }}>
                {blockedWhy}
              </Alert>
            )}
            {inLabBee ? (
              <Alert severity="info" sx={{ mb: 1.5 }}>
                Issued in Lab Bee as {test.report.reportNumber}: the number, issue date and ULR are taken from the issue.
              </Alert>
            ) : (
              <Grid container spacing={1.5} sx={{ mb: 1.5 }}>
                <Grid item xs={12} sm={7}>
                  <TextField
                    fullWidth
                    size="small"
                    required
                    label="Original report number"
                    placeholder="e.g. 149/2611/HT/MISTRAL"
                    value={orig.number}
                    onChange={(e) => setOrig({ ...orig, number: e.target.value })}
                    error={missing && !orig.number.trim()}
                  />
                </Grid>
                <Grid item xs={12} sm={5}>
                  <TextField
                    fullWidth
                    size="small"
                    required
                    type="date"
                    label="Original issue date"
                    InputLabelProps={{ shrink: true }}
                    inputProps={{ max: dayjs().format("YYYY-MM-DD") }}
                    value={orig.date}
                    onChange={(e) => setOrig({ ...orig, date: e.target.value })}
                    error={missing && !orig.date}
                  />
                </Grid>
                <Grid item xs={12} sm={4}>
                  <TextField select fullWidth size="small" label="Report type" value={orig.type} onChange={(e) => setOrig({ ...orig, type: e.target.value })}>
                    <MenuItem value="NABL">NABL</MenuItem>
                    <MenuItem value="NON-NABL">NON-NABL</MenuItem>
                  </TextField>
                </Grid>
                {orig.type === "NABL" && (
                  <Grid item xs={12} sm={8}>
                    <TextField
                      fullWidth
                      size="small"
                      required
                      label="ULR number (kept on the amendment)"
                      value={orig.ulr}
                      onChange={(e) => setOrig({ ...orig, ulr: e.target.value })}
                      error={missing && !orig.ulr.trim()}
                    />
                  </Grid>
                )}
                <Grid item xs={12} sm={4}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="This amendment is"
                    value={orig.amendNo}
                    onChange={(e) => setOrig({ ...orig, amendNo: e.target.value })}
                    helperText="A2... if earlier ones were made outside Lab Bee"
                  >
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <MenuItem key={n} value={String(n)}>
                        A{n}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                {preview && (
                  <Grid item xs={12} sm={8} sx={{ display: "flex", alignItems: "center" }}>
                    <Typography variant="body2">
                      New number: <b>{preview}</b>
                    </Typography>
                  </Grid>
                )}
              </Grid>
            )}
            <AmendFields value={value} onChange={setValue} missing={missing} />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        <Button variant="contained" color="warning" disabled={!test || hardBlocked || busy} onClick={start}>
          {busy ? "Starting..." : "Start the amendment"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
