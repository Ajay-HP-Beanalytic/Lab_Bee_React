import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import SettingsIcon from "@mui/icons-material/Settings";
import CloseIcon from "@mui/icons-material/Close";
import JCAllocationSettings from "./JCAllocationSettings";
import * as XLSX from "xlsx";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import dayjs from "dayjs";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";
import { PagedTable, SectionTitle, Tiles } from "./Dashboards/dashboardParts";
import TablePeriodFilter, { usePeriodFilter } from "../common/TablePeriodFilter";

const STATE_COLORS = { "Free": "success", "Moderately loaded": "warning", "Occupied": "error" };
// "Free · 2 JC": free now, with the job cards they own / support waiting
const stateLabel = (p) => (p.state === "Free" && p.jobcardCount ? `Free · ${p.jobcardCount} JC` : p.state);
const STATUS_COLORS = { "Open": "warning", "Running": "info", "Test Completed": "secondary", "Closed": "success", "Close": "success" };

// Excel: the tiles, the team and the job cards shown in the table (current filters)
function exportAllocation(data, rows, labName, periodLabel) {
  const k = data.kpis;
  const date = (v) => (v ? dayjs(v).format("DD-MM-YYYY") : "");
  const wb = XLSX.utils.book_new();
  const add = (name, list, widths) => {
    const ws = XLSX.utils.json_to_sheet(list.length ? list : [{ "No data": "" }]);
    if (widths) ws["!cols"] = widths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add(
    "Summary",
    [
      ["Exported on", dayjs().format("DD-MM-YYYY HH:mm")],
      ["Exported by", data.me],
      ["Job cards period", periodLabel],
      ["People free", k.free],
      ["Moderately loaded", k.moderately_loaded],
      ["Occupied", k.occupied],
      ["Occupied at (tests running)", data.settings?.occupiedAt],
      ["Open job cards (workload)", k.open],
      ["No owner yet", k.unassigned],
      ["At Test Completed", k.test_completed],
      [`Stale (no test activity in ${data.settings?.staleDays} days)`, k.stale],
      ["Tests running", k.running_tests],
      ["All tests ended", k.ready_to_close],
      ["Open over 30 days", k.over_30_days],
    ].map(([Item, Value]) => ({ Item, Value })),
    [22, 30],
  );
  add(
    "Team",
    data.people.map((p) => ({
      Name: p.name,
      Role: p.role,
      State: p.state,
      "Tests running (started by them)": p.testsRunning,
      "Running tests": p.runningTests.join("; "),
      Owns: p.owned,
      Supports: p.supporting,
      "Job cards": p.jobcards.join(", "),
    })),
    [24, 20, 18, 14, 50, 7, 9, 60],
  );
  add(
    "Job cards",
    rows.map((r) => ({
      "JC number": r.jcNumber,
      "Open date": date(r.openDate),
      "Days open": r.days ?? "",
      Company: r.company,
      Customer: r.customer,
      Phone: r.phone,
      Email: r.email,
      Status: r.status,
      Stale: r.stale ? "Yes" : "",
      "Last test activity": date(r.lastActivity),
      Owner: r.owner,
      "Supporting staff": r.supportStaff.join(", "),
      Tests: r.tests,
      "Tests ended": r.ended,
      "Tests running": r.running,
      "Running tests": r.runningTests.join(", "),
      "Not started": r.notStarted,
      ...(data.nas ? { "NAS uploads to confirm": r.nasPending } : {}),
      "Assigned by": r.assignedBy,
      "Assigned on": r.assignedAt ? dayjs(r.assignedAt).format("DD-MM-YYYY HH:mm") : "",
    })),
    [16, 11, 9, 30, 20, 14, 26, 14, 7, 12, 20, 30, 6, 11, 13, 30, 11, ...(data.nas ? [12] : []), 20, 17],
  );
  XLSX.writeFile(wb, `${labName}_JC_Allocation_${dayjs().format("YYYY-MM-DD")}.xlsx`);
}

// Job card owner and supporting staff (Lab Manager / Lab Incharge / Administration, or
// anyone taking a job card with no owner yet)
function AssignDialog({ lab, row, people, canAssign, me, onClose, onSaved }) {
  const [owner, setOwner] = useState(row?.owner || "");
  const [support, setSupport] = useState(row?.supportStaff || []);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setOwner(row?.owner || "");
    setSupport(row?.supportStaff || []);
  }, [row]);
  if (!row) return null;
  const names = [...new Set([...people.map((p) => p.name), owner, ...support].filter(Boolean))];
  const stateOf = (n) => people.find((p) => p.name === n);
  const canChangeStaff = canAssign || owner === me;

  const save = async () => {
    setSaving(true);
    try {
      await axios.put(`${serverBaseAddress}/api/jc-allocation/${lab}/owner`, { jcNumber: row.jcNumber, owner, supportStaff: support });
      toast.success(`Job card ${row.jcNumber} updated`);
      onSaved();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        Allocate {row.jcNumber}
        <Typography variant="body2" color="text.secondary">
          {row.company}
        </Typography>
      </DialogTitle>
      <DialogContent>
        <Stack gap={2} mt={1}>
          <Autocomplete
            options={names}
            value={owner || null}
            onChange={(e, v) => setOwner(v || "")}
            disabled={!canAssign}
            renderOption={(props, n) => {
              const p = stateOf(n);
              return (
                <li {...props} key={n}>
                  <Box display="flex" justifyContent="space-between" width="100%" gap={1}>
                    <span>{n}</span>
                    {p && <Chip size="small" color={STATE_COLORS[p.state]} variant="outlined" label={stateLabel(p)} />}
                  </Box>
                </li>
              );
            }}
            renderInput={(params) => <TextField {...params} label="Job card owner (in charge)" helperText={canAssign ? "" : "Only you can be chosen: take this job card"} />}
          />
          {!canAssign && !row.owner && owner !== me && (
            <Button variant="outlined" startIcon={<AssignmentIndIcon />} onClick={() => setOwner(me)}>
              Take responsibility
            </Button>
          )}
          <Autocomplete
            multiple
            filterSelectedOptions
            options={names.filter((n) => n !== owner)}
            value={support}
            onChange={(e, v) => setSupport(v.slice(0, 10))}
            disabled={!canChangeStaff}
            renderInput={(params) => <TextField {...params} label="Supporting staff" />}
          />
          <Typography variant="caption" color="text.secondary">
            The owner and new supporting staff are notified. The change is written to the job card history.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Job card allocation for a lab (ts1 / ts2): who is working and who is free, the open
 * job cards with their owner, and assigning them.
 */
export default function JCAllocation({ lab = "ts1" }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState(new URLSearchParams(location.search).get("mine") === "1" ? "mine" : "all");
  // period (JC open date), year, month, date range and search - this month by default.
  // A period lists every job card opened in it (closed ones too); "All time" the open ones.
  const pf = usePeriodFilter({ kind: "year", year: new Date().getFullYear(), month: new Date().getMonth() + 1 });
  const fromDay = pf.from ? pf.from.format("YYYY-MM-DD") : "";
  const toDay = pf.to ? pf.to.format("YYYY-MM-DD") : "";
  const [editing, setEditing] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const title = lab === "ts2" ? "TS2 Job Card Allocation" : "TS1 Job Card Allocation";

  const load = useCallback(() => {
    setLoading(true);
    axios
      .get(`${serverBaseAddress}/api/jc-allocation/${lab}/board`, { params: { from: fromDay || undefined, to: toDay || undefined } })
      .then((b) => {
        setData(b.data);
        setError("");
      })
      .catch((e) => setError(e.response?.data?.message || "Could not load the allocation"))
      .finally(() => setLoading(false));
  }, [lab, fromDay, toDay]);
  useEffect(load, [load]);

  const open = (r) =>
    lab === "ts2" ? navigate(`/emi_jobcard/${r.id}`) : navigate("/jobcard_dashboard", { state: { openJcId: r.id } });

  const { inPeriod, matches } = pf;
  // the job cards in the chosen period (by JC open date) and matching the search
  const inView = useMemo(() => {
    if (!data) return [];
    return data.jobcards.filter(
      (r) =>
        inPeriod(r.openDate) &&
        matches([r.jcNumber, r.company, r.customer, r.phone, r.email, r.owner, r.supportStaff.join(" "), r.assignedBy, r.status]),
    );
  }, [data, inPeriod, matches]);
  const rows = useMemo(
    () =>
      data
        ? inView.filter((r) => (filter === "mine" ? r.owner === data.me || r.supportStaff.includes(data.me) : filter === "unassigned" ? !r.owner : true))
        : [],
    [data, inView, filter],
  );

  if (error) {
    return (
      <Box p={2}>
        <Alert severity="error">{error}</Alert>
      </Box>
    );
  }
  if (!data) {
    return (
      <Box textAlign="center" py={8}>
        <CircularProgress />
      </Box>
    );
  }
  const k = data.kpis;
  const occ = data.settings?.occupiedAt || 3;
  const mineCount = inView.filter((r) => r.owner === data.me || r.supportStaff.includes(data.me)).length;
  const unassignedCount = inView.filter((r) => !r.owner).length;

  const columns = [
    { label: "JC", render: (r) => <b>{r.jcNumber}</b> },
    {
      label: "Customer",
      render: (r) => (
        <Box minWidth={200}>
          <Typography variant="body2" fontWeight={600}>
            {r.company || "–"}
          </Typography>
          {(r.customer || r.phone || r.email) && (
            <Typography variant="caption" color="text.secondary" display="block" lineHeight={1.35}>
              {[r.customer, r.phone].filter(Boolean).join(" · ")}
              {r.email ? (
                <>
                  <br />
                  {r.email}
                </>
              ) : null}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      label: "Owner",
      render: (r) =>
        r.owner ? (
          <Box>
            <Typography variant="body2" fontWeight={r.owner === data.me ? 700 : 400}>
              {r.owner}
            </Typography>
            {r.supportStaff.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                With {r.supportStaff.join(", ")}
              </Typography>
            )}
          </Box>
        ) : (
          <Chip size="small" color="error" variant="outlined" label="No owner" />
        ),
    },
    { label: "Status", render: (r) => <Chip size="small" color={STATUS_COLORS[r.status] || "default"} label={r.status} /> },
    {
      label: "Tests",
      render: (r) => (
        <Tooltip title={r.runningTests.length ? `Running: ${r.runningTests.join(", ")}` : ""}>
          <Box>
            {r.tests ? `${r.ended}/${r.tests} ended` : "No tests yet"}
            {r.running > 0 && <Chip size="small" color="info" sx={{ ml: 0.5 }} label={`${r.running} running`} />}
            {r.readyToClose && <Chip size="small" color="success" sx={{ ml: 0.5 }} label="All ended" />}
            {r.stale && <Chip size="small" color="warning" variant="outlined" sx={{ ml: 0.5 }} label="Stale" />}
            {data.nas && r.nasPending > 0 && <Chip size="small" color="warning" variant="outlined" sx={{ ml: 0.5 }} label={`${r.nasPending} NAS`} />}
          </Box>
        </Tooltip>
      ),
    },
    { label: "Days open", field: "days", align: "right" },
    {
      label: "Assigned by",
      render: (r) =>
        r.assignedBy ? (
          <Box>
            <Typography variant="body2">{r.assignedBy}</Typography>
            {r.assignedAt && (
              <Typography variant="caption" color="text.secondary">
                {dayjs(r.assignedAt).format("DD MMM YYYY, HH:mm")}
              </Typography>
            )}
          </Box>
        ) : (
          "–"
        ),
    },
    {
      label: "",
      render: (r) =>
        data.canAssign || (!r.owner || r.owner === data.me) ? (
          <Button
            size="small"
            variant="outlined"
            onClick={(e) => {
              e.stopPropagation();
              setEditing(r);
            }}
          >
            {data.canAssign ? (r.owner ? "Change" : "Assign") : r.owner ? "Staff" : "Take"}
          </Button>
        ) : null,
    },
  ];

  return (
    <Box sx={{ p: { xs: 1, md: 2 } }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap" mb={1}>
        <Box flex={1} minWidth={220}>
          <Typography variant="h5" fontWeight={700} color="#003366">
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Who is working and who is free, and the open job cards with their owner.
            {data.canAssign ? " Assign a job card with Assign / Change." : ""}
          </Typography>
        </Box>
        <Button
          variant="outlined"
          size="small"
          startIcon={<FileDownloadIcon />}
          onClick={() => exportAllocation(data, rows, lab === "ts2" ? "TS2" : "TS1", fromDay || toDay ? pf.label : "All open")}
        >
          Export to Excel
        </Button>
        <Button variant="outlined" size="small" startIcon={<SettingsIcon />} onClick={() => setSettingsOpen(true)}>
          Settings
        </Button>
        <Tooltip title="Reload">
          <IconButton onClick={load}>{loading ? <CircularProgress size={22} /> : <RefreshIcon />}</IconButton>
        </Tooltip>
      </Stack>

      <Tiles
        items={[
          { label: "People free", value: k.free, hint: "No running test started by them (may still own / support job cards)" },
          { label: "Moderately loaded", value: k.moderately_loaded, hint: `1 to ${occ - 1} running tests started by them` },
          { label: "Occupied", value: k.occupied, warn: true, hint: `${occ} or more running tests started by them, or a test that needs someone present` },
          { label: "Open job cards", value: k.open, hint: "Workload: not at Test Completed and not stale" },
          { label: "No owner yet", value: k.unassigned, warn: true, onClick: () => setFilter("unassigned") },
          { label: "Stale", value: k.stale, warn: true, hint: `Opened over ${data.settings?.staleDays} days ago, no test started / ended since` },
          { label: "Tests running", value: k.running_tests, hint: "Started and not ended (no end date yet counts as running)" },
          { label: "All tests ended", value: k.ready_to_close, hint: "Ready for the next step (Test Completed / reports)" },
          { label: "Open over 30 days", value: k.over_30_days, warn: true },
          ...(data.nas ? [{ label: "My NAS uploads to confirm", value: k.my_nas_pending, warn: true, hint: "Photos / graphs of my job cards not confirmed on the BEA NAS" }] : []),
        ]}
      />

      <SectionTitle note="Free first. A person's load is the running tests they started. Hover a name for details">Team</SectionTitle>
      <Grid container spacing={1}>
        {data.people.map((p) => (
          <Grid item xs={12} sm={6} md={4} lg={3} key={p.name}>
            <Tooltip
              title={
                <Box>
                  <div>{p.runningTests.length ? `Running: ${p.runningTests.join("; ")}` : "No running test started by them"}</div>
                  <div>{p.jobcards.length ? `Job cards: ${p.jobcards.join(", ")}` : "No active job cards"}</div>
                </Box>
              }
            >
              <Paper variant="outlined" sx={{ p: 1.25, height: "100%", borderLeft: 4, borderLeftColor: `${STATE_COLORS[p.state]}.main` }}>
                <Box display="flex" justifyContent="space-between" alignItems="center" gap={1}>
                  <Box minWidth={0}>
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {p.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap display="block">
                      {p.role}
                    </Typography>
                  </Box>
                  <Chip size="small" color={STATE_COLORS[p.state]} label={stateLabel(p)} />
                </Box>
                <Typography variant="caption" color="text.secondary">
                  Running {p.testsRunning}
                  {p.presenceRunning ? ` (${p.presenceRunning} needs presence)` : ""} · Owns {p.owned} · Supports {p.supporting}
                </Typography>
              </Paper>
            </Tooltip>
          </Grid>
        ))}
        {!data.people.length && (
          <Grid item xs={12}>
            <Typography variant="body2" color="text.secondary">
              No active users in this lab's department.
            </Typography>
          </Grid>
        )}
      </Grid>

      <SectionTitle note="Click a row to open the job card">Open job cards</SectionTitle>
      <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Box mb={1.5}>
            <TablePeriodFilter pf={pf} dateLabel="JC open date" searchPlaceholder="JC, customer, owner, status…" />
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
              {fromDay || toDay
                ? "Every job card opened in this period, closed ones too - newest first."
                : "All time: the job cards not closed yet - newest first."}{" "}
              The tiles and the team list always show today's workload (stale job cards and those at Test Completed are not counted).
            </Typography>
          </Box>
          <Stack mb={1} direction="row" gap={1} alignItems="center" flexWrap="wrap">
            {[
              ["all", `${fromDay || toDay ? `All opened in ${pf.label}` : "All open"} · ${inView.length}`],
              ["mine", `Assigned to me · ${mineCount}`],
              ["unassigned", `No owner · ${unassignedCount}`],
            ].map(([v, label]) => (
              <Chip key={v} label={label} color={filter === v ? "primary" : "default"} variant={filter === v ? "filled" : "outlined"} onClick={() => setFilter(v)} />
            ))}
            {pf.active && (
              <>
                <Typography variant="caption" color="text.secondary" ml={1}>
                  {pf.label}
                  {pf.search.trim() ? ` · matching "${pf.search.trim()}"` : ""}
                </Typography>
                <Button size="small" onClick={pf.reset}>
                  Clear filters
                </Button>
              </>
            )}
          </Stack>
        <PagedTable rows={rows} columns={columns} rowKey={(r) => r.id} onRowClick={open} minWidth={1000} perPage={10} maxHeight={640} />
      </Paper>

      <Dialog open={settingsOpen} onClose={() => setSettingsOpen(false)} fullWidth maxWidth="md">
        <DialogTitle sx={{ display: "flex", alignItems: "center" }}>
          <Box flex={1}>{lab === "ts2" ? "TS2" : "TS1"} allocation settings</Box>
          <IconButton onClick={() => setSettingsOpen(false)} aria-label="Close">
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {settingsOpen && <JCAllocationSettings lab={lab} onSaved={load} />}
        </DialogContent>
      </Dialog>

      <AssignDialog
        lab={lab}
        row={editing}
        people={data.people}
        canAssign={data.canAssign}
        me={data.me}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          load();
        }}
      />
    </Box>
  );
}
