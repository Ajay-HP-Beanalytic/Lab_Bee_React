import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import TuneIcon from "@mui/icons-material/Tune";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";

/** The chambers left out of a slot booking page ("ts1" or "emi"), shared by everyone */
export function useHiddenChambers(lab) {
  const [hidden, setHidden] = useState([]);
  useEffect(() => {
    axios
      .get(`${serverBaseAddress}/api/slot-booking/hidden-chambers`, { params: { lab } })
      .then((r) => setHidden(r.data.hidden || []))
      .catch(() => setHidden([])); // show everything if the list can't be loaded
  }, [lab]);
  return [hidden, setHidden];
}

/**
 * "Chambers shown" button: tick the chambers / equipment shown in the slot booking views.
 * One shared list per lab (anyone can change it); by default every chamber is shown.
 * chambers: [{ key, label, detail? }]
 */
export default function ChamberDisplayFilter({ lab, chambers, hidden, onSaved }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(new Set()); // the ones shown
  const [find, setFind] = useState("");
  const [saving, setSaving] = useState(false);

  const shownCount = chambers.filter((c) => !hidden.includes(c.key)).length;
  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    return q ? chambers.filter((c) => `${c.label} ${c.detail || ""}`.toLowerCase().includes(q)) : chambers;
  }, [chambers, find]);

  const openDialog = () => {
    setPicked(new Set(chambers.filter((c) => !hidden.includes(c.key)).map((c) => c.key)));
    setFind("");
    setOpen(true);
  };
  const toggle = (key) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const setAll = (on) =>
    setPicked((s) => {
      const n = new Set(s);
      list.forEach((c) => (on ? n.add(c.key) : n.delete(c.key)));
      return n;
    });

  const save = async () => {
    if (!picked.size) return toast.warning("Keep at least one chamber shown");
    setSaving(true);
    try {
      // keep hidden names that aren't in today's list (a chamber out for repair comes back hidden)
      const others = hidden.filter((k) => !chambers.some((c) => c.key === k));
      const next = [...others, ...chambers.filter((c) => !picked.has(c.key)).map((c) => c.key)];
      const r = await axios.put(`${serverBaseAddress}/api/slot-booking/hidden-chambers`, { lab, hidden: next });
      onSaved(r.data.hidden || next);
      setOpen(false);
      toast.success("Chamber list saved for everyone");
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not save the chamber list");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outlined" size="small" startIcon={<TuneIcon />} onClick={openDialog} sx={{ whiteSpace: "nowrap" }}>
        Chambers shown ({shownCount} of {chambers.length})
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Chambers and equipment shown</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Untick the ones not used for slot booking. This list is shared: everyone sees the same chambers. New chambers are shown until someone unticks them.
          </Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ mb: 1 }}>
            <TextField size="small" fullWidth placeholder="Find a chamber" value={find} onChange={(e) => setFind(e.target.value)} />
            <Stack direction="row" spacing={1}>
              <Button size="small" onClick={() => setAll(true)}>
                Tick all
              </Button>
              <Button size="small" onClick={() => setAll(false)}>
                Untick all
              </Button>
            </Stack>
          </Stack>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, columnGap: 1 }}>
            {list.map((c) => (
              <FormControlLabel
                key={c.key}
                control={<Checkbox size="small" checked={picked.has(c.key)} onChange={() => toggle(c.key)} />}
                label={
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {c.label}
                    </Typography>
                    {c.detail && (
                      <Typography variant="caption" color="text.secondary">
                        {c.detail}
                      </Typography>
                    )}
                  </Box>
                }
              />
            ))}
          </Box>
          {!list.length && (
            <Typography variant="body2" color="text.secondary">
              No chamber matches.
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Typography variant="caption" color="text.secondary" sx={{ mr: "auto", pl: 1 }}>
            {picked.size} of {chambers.length} shown
          </Typography>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
