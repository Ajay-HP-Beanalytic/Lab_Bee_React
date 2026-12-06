import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import AutoModeIcon from "@mui/icons-material/AutoMode";
import ChecklistIcon from "@mui/icons-material/Checklist";
import LockIcon from "@mui/icons-material/Lock";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";
import { UserContext } from "../Pages/UserContext";
import { errorText } from "./ReportWorkflow/reportWorkflow";
import JCAllocationSettings from "./JCAllocationSettings";

const WHO = [
  ["anyone", "Anyone working on the job card"],
  ["reviewer", "Quality team / Lab Manager"],
  ["lab_manager", "Lab Manager only"],
];
const WHO_TEXT = { ...Object.fromEntries(WHO), owner: "Job card owner / Lab Manager" };

const STEPS = [
  {
    id: "tests",
    no: 1,
    title: "Step 1 - before Test Completed",
    text: "Every needed item turned on here must be done before anyone marks the job card Test Completed.",
    color: "#1565c0",
  },
  {
    id: "close",
    no: 2,
    title: "Step 2 - before closing",
    text: "Every needed item turned on here (and in step 1) must be done before the Lab Manager closes the job card.",
    color: "#2e7d32",
  },
];

function ItemEditor({ item, onSave, onCancel }) {
  const [v, setV] = useState(item);
  return (
    <Paper variant="outlined" sx={{ p: 1.5, my: 1, bgcolor: "grey.50", borderStyle: "dashed" }}>
      <Stack spacing={1.5}>
        <TextField size="small" label="What has to be checked" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} autoFocus />
        <TextField size="small" label="Help text (optional)" value={v.help || ""} onChange={(e) => setV({ ...v, help: e.target.value })} />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          {v.kind !== "auto" && (
            <TextField select size="small" label="Who ticks it" value={WHO_TEXT[v.who] && v.who !== "owner" ? v.who : "anyone"} onChange={(e) => setV({ ...v, who: e.target.value })} sx={{ minWidth: 260 }}>
              {WHO.map(([k, t]) => (
                <MenuItem key={k} value={k}>
                  {t}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            select
            size="small"
            label="Step"
            value={v.stage || "close"}
            onChange={(e) => setV({ ...v, stage: e.target.value })}
            disabled={!!v.stageLocked}
            helperText={v.stageLocked ? "This built-in item stays in its step" : ""}
            sx={{ minWidth: 260 }}
          >
            {STEPS.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.title}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        {!v.builtIn && (
          <FormControlLabel
            control={<Switch size="small" checked={v.required !== false} onChange={(e) => setV({ ...v, required: e.target.checked })} />}
            label={
              v.required !== false
                ? "Needed: it must be done before this step"
                : "Optional: shown with a Mark done button, but doesn't stop the step"
            }
          />
        )}
        <Stack direction="row" spacing={1}>
          <Button variant="contained" size="small" onClick={() => onSave(v)} disabled={!String(v.label || "").trim()}>
            Save
          </Button>
          <Button size="small" onClick={onCancel}>
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

function ChecklistSettings({ canManage }) {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      axios
        .get(`${serverBaseAddress}/api/ts1/checklist-items`)
        .then((r) => setItems((r.data.items || []).filter((i) => i.scope === "jobcard")))
        .catch((e) => toast.error(errorText(e))),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const put = (v) => (v.id ? axios.put(`${serverBaseAddress}/api/ts1/checklist-items/${v.id}`, v) : axios.post(`${serverBaseAddress}/api/ts1/checklist-items`, v));
  const save = async (v) => {
    setBusy(true);
    try {
      await put({ ...v, scope: "jobcard" });
      setEditing(null);
      await load();
      toast.success("Saved");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (it) => {
    if (!window.confirm(`Delete "${it.label}"?`)) return;
    try {
      const r = await axios.delete(`${serverBaseAddress}/api/ts1/checklist-items/${it.id}`);
      if (r.data.turnedOff) toast.info("It was already ticked on some job cards, so it was turned off instead.");
      load();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const move = async (list, i, dir) => {
    const a = list[i];
    const b = list[i + dir];
    if (!b) return;
    setBusy(true);
    try {
      await put({ ...a, sortOrder: b.sortOrder });
      await put({ ...b, sortOrder: a.sortOrder === b.sortOrder ? a.sortOrder + dir : a.sortOrder });
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      {STEPS.map((step) => {
        const list = items.filter((i) => i.stage === step.id);
        const on = list.filter((i) => i.isActive).length;
        return (
          <Card key={step.id} variant="outlined" sx={{ borderLeft: `4px solid ${step.color}` }}>
            <CardContent sx={{ pb: "16px !important" }}>
              <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 0.5 }}>
                <Avatar sx={{ bgcolor: step.color, width: 30, height: 30, fontSize: 15 }}>{step.no}</Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography fontWeight={700}>{step.title}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {step.text}
                  </Typography>
                </Box>
                <Chip size="small" label={`${on} of ${list.length} on`} />
                {canManage && (
                  <Button size="small" startIcon={<AddIcon />} onClick={() => setEditing({ stage: step.id, label: "", who: "anyone", kind: "manual", required: true })}>
                    Add
                  </Button>
                )}
              </Stack>
              {editing && !editing.id && editing.stage === step.id && <ItemEditor item={editing} onSave={save} onCancel={() => setEditing(null)} />}
              {list.map((it, i) =>
                editing?.id === it.id ? (
                  <ItemEditor key={it.id} item={editing} onSave={save} onCancel={() => setEditing(null)} />
                ) : (
                  <Stack
                    key={it.id}
                    direction="row"
                    alignItems="center"
                    spacing={1}
                    sx={{ py: 1, px: 0.5, borderBottom: "1px solid", borderColor: "divider", opacity: it.isActive ? 1 : 0.5, "&:last-of-type": { borderBottom: 0 } }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {it.label}
                      </Typography>
                      {it.help && (
                        <Typography variant="caption" color="text.secondary" display="block">
                          {it.help}
                        </Typography>
                      )}
                      <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: "wrap", rowGap: 0.5 }}>
                        {it.kind === "auto" ? (
                          <Chip size="small" icon={<AutoModeIcon />} variant="outlined" color="info" label="Checked by Lab Bee" />
                        ) : (
                          <Chip size="small" variant="outlined" label={`Ticked by: ${WHO_TEXT[it.who] || it.who}`} />
                        )}
                        {it.stageLocked && <Chip size="small" icon={<LockIcon />} variant="outlined" label="Fixed step" />}
                        {!it.required && <Chip size="small" variant="outlined" color="default" label="Optional - doesn't block" />}
                        {!it.isActive && <Chip size="small" label="Turned off" />}
                      </Stack>
                    </Box>
                    {canManage && (
                      <Stack direction="row" alignItems="center" spacing={0.25}>
                        <Tooltip title={it.isActive ? "Turn off" : "Turn on"}>
                          <Switch size="small" checked={it.isActive} disabled={busy} onChange={(e) => save({ ...it, isActive: e.target.checked })} />
                        </Tooltip>
                        <IconButton size="small" disabled={busy || i === 0} onClick={() => move(list, i, -1)} aria-label="Move up">
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" disabled={busy || i === list.length - 1} onClick={() => move(list, i, 1)} aria-label="Move down">
                          <ArrowDownwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" onClick={() => setEditing(it)} aria-label="Edit">
                          <EditIcon fontSize="small" />
                        </IconButton>
                        {!it.builtIn && (
                          <IconButton size="small" color="error" onClick={() => remove(it)} aria-label="Delete">
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Stack>
                    )}
                  </Stack>
                )
              )}
              {!list.length && (
                <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
                  No items in this step.
                </Typography>
              )}
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
}

/**
 * JC Settings (TS1): settings of the job cards, for the Lab Manager and Administration.
 * The job card checklist (step 1 before Test Completed, step 2 before closing) and the
 * allocation board settings (who is free / occupied, tests that need someone present).
 */
export default function JCSettings() {
  const { access, loggedInUserRole } = useContext(UserContext);
  const canManage = !!access?.isAdmin || loggedInUserRole === "Lab Manager";
  const [tab, setTab] = useState("checklist");

  return (
    <Box sx={{ minWidth: 0, px: { xs: 0.5, sm: 0 }, maxWidth: 1000 }}>
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ mb: 1 }}>
        <Avatar sx={{ bgcolor: "#003366" }}>
          <ChecklistIcon />
        </Avatar>
        <Box>
          <Typography fontWeight={700} color="#003366" sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" } }}>
            JC Settings
          </Typography>
          <Typography variant="body2" color="text.secondary">
            How TS1 job cards are completed and closed. Report checks, signatories and report images stay in Reports → Settings.
          </Typography>
        </Box>
      </Stack>
      {!canManage ? (
        <Alert severity="info">Only the Lab Manager and Administration can open JC Settings.</Alert>
      ) : (
        <>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} variant="scrollable" sx={{ mb: 2 }}>
            <Tab value="checklist" label="Job card checklist" />
            <Tab value="allocation" label="Job card allocation" />
          </Tabs>
          {tab === "checklist" && <ChecklistSettings canManage={canManage} />}
          {tab === "allocation" && <JCAllocationSettings lab="ts1" />}
        </>
      )}
    </Box>
  );
}
