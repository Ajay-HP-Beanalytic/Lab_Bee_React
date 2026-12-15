import { useCallback, useContext, useEffect, useState } from "react";
import axios from "axios";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import {
  Alert,
  Box,
  Button,
  Grid,
  IconButton,
  Paper,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import DeleteIcon from "@mui/icons-material/Delete";
import { serverBaseAddress } from "../Pages/APIPage";
import { UserContext } from "../Pages/UserContext";
import AiUsageCard from "../Assistant/AiUsageCard";

const today = () => new Date().toISOString().slice(0, 10);
const yearLater = (d) => {
  const x = new Date(d);
  x.setFullYear(x.getFullYear() + 1);
  return x.toISOString().slice(0, 10);
};

// Claude credits bought on the Claude Console. Lab Bee subtracts the cost it
// logs from these to show what is left (the API does not report the balance).
function AiCreditsTab() {
  const [purchases, setPurchases] = useState([]);
  const [form, setForm] = useState({ amount_usd: "", purchased_on: today(), expires_on: yearLater(today()), note: "" });
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const load = useCallback(() => {
    axios
      .get(`${serverBaseAddress}/api/ai/usage`)
      .then((res) => setPurchases(res.data.purchases))
      .catch((err) => toast.error(err.response?.data?.error || "Could not load the credits"));
  }, []);
  useEffect(load, [load, refresh]);

  const set = (k) => (e) => {
    const v = e.target.value;
    setForm((f) => ({ ...f, [k]: v, ...(k === "purchased_on" && v ? { expires_on: yearLater(v) } : {}) }));
  };

  const add = () => {
    setSaving(true);
    axios
      .post(`${serverBaseAddress}/api/ai/credits`, form)
      .then(() => {
        toast.success("Credits added");
        setForm({ amount_usd: "", purchased_on: today(), expires_on: yearLater(today()), note: "" });
        setRefresh((n) => n + 1);
      })
      .catch((err) => toast.error(err.response?.data?.error || "Could not add"))
      .finally(() => setSaving(false));
  };

  const remove = (p) => {
    if (!window.confirm(`Remove the entry of $${p.amount_usd} bought on ${String(p.purchased_on).slice(0, 10)}?`)) return;
    axios
      .delete(`${serverBaseAddress}/api/ai/credits/${p.id}`)
      .then(() => setRefresh((n) => n + 1))
      .catch((err) => toast.error(err.response?.data?.error || "Could not remove"));
  };

  return (
    <Box>
      <AiUsageCard key={refresh} />
      <Paper variant="outlined" sx={{ p: { xs: 1, sm: 1.5 } }}>
        <Typography fontWeight={700} gutterBottom>
          Credits bought
        </Typography>
        <Typography variant="body2" color="text.secondary" mb={1.5}>
          Enter each credit purchase from the Claude Console (Billing). Prepaid credits usually expire one year after purchase; check the date shown in the Console.
        </Typography>
        <Grid container spacing={1} alignItems="center" mb={1.5}>
          <Grid item xs={6} sm={2}>
            <TextField size="small" fullWidth label="Amount (USD)" type="number" inputProps={{ min: 0, step: "0.01" }} value={form.amount_usd} onChange={set("amount_usd")} />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField size="small" fullWidth label="Bought on" type="date" InputLabelProps={{ shrink: true }} value={form.purchased_on} onChange={set("purchased_on")} />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField size="small" fullWidth label="Expires on" type="date" InputLabelProps={{ shrink: true }} value={form.expires_on} onChange={set("expires_on")} />
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField size="small" fullWidth label="Note" value={form.note} onChange={set("note")} />
          </Grid>
          <Grid item xs={12} sm={2}>
            <Button fullWidth variant="contained" disabled={saving || !form.amount_usd || !form.purchased_on} onClick={add}>
              Add
            </Button>
          </Grid>
        </Grid>
        <TableContainer sx={{ overflowX: "auto" }}>
          <Table size="small" sx={{ minWidth: 480 }}>
            <TableHead>
              <TableRow>
                <TableCell>Bought on</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Expires on</TableCell>
                <TableCell>Note</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {purchases.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{String(p.purchased_on).slice(0, 10)}</TableCell>
                  <TableCell align="right">${Number(p.amount_usd).toFixed(2)}</TableCell>
                  <TableCell>{p.expires_on ? String(p.expires_on).slice(0, 10) : "–"}</TableCell>
                  <TableCell>{p.note || ""}</TableCell>
                  <TableCell align="right">
                    <Tooltip title="Remove this entry">
                      <IconButton size="small" onClick={() => remove(p)}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {!purchases.length && (
                <TableRow>
                  <TableCell colSpan={5}>
                    <Typography variant="body2" color="text.secondary">
                      No credits entered yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Box>
  );
}

/**
 * Quotation Settings. For now: AI credits (Administration). Quote types (SAC/HSN,
 * GST, validity, payment terms) and departments come next.
 */
export default function QuotationSettings() {
  const { access } = useContext(UserContext);
  const [params, setParams] = useSearchParams();
  const tabs = [access?.isAdmin && { id: "ai", label: "AI credits" }].filter(Boolean);
  const tab = tabs.find((t) => t.id === params.get("tab"))?.id || tabs[0]?.id;

  return (
    <Box sx={{ minWidth: 0, px: { xs: 0.5, sm: 0 } }}>
      <Typography fontWeight={700} color="#003366" sx={{ fontSize: { xs: "1.25rem", sm: "1.5rem" } }}>
        Quotation Settings
      </Typography>
      <Typography variant="body2" color="text.secondary" mb={1}>
        Settings used for quotations and the AI that prepares them.
      </Typography>
      {!tabs.length ? (
        <Alert severity="info">Nothing to set here for your department yet.</Alert>
      ) : (
        <>
          <Tabs value={tab} onChange={(e, v) => setParams({ tab: v })} variant="scrollable" sx={{ mb: 1.5 }}>
            {tabs.map((t) => (
              <Tab key={t.id} value={t.id} label={t.label} />
            ))}
          </Tabs>
          {tab === "ai" && <AiCreditsTab />}
        </>
      )}
    </Box>
  );
}
