import { useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Alert, Box, Button, Chip, Grid, LinearProgress, Paper, Tooltip, Typography } from "@mui/material";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import { serverBaseAddress } from "../Pages/APIPage";

const usd = (v, d = 2) => (v === null || v === undefined ? "–" : `$${Number(v).toFixed(d)}`);
const num = (v) => Number(v || 0).toLocaleString("en-IN");

function Figure({ label, value, hint, color }) {
  return (
    <Tooltip title={hint || ""}>
      <Box>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography fontWeight={700} color={color} sx={{ fontSize: { xs: "1rem", sm: "1.15rem" } }}>
          {value}
        </Typography>
      </Box>
    </Tooltip>
  );
}

/**
 * Administration only: Claude credits left, cost this month and per email.
 * Credits are entered in Quotation Settings → AI credits.
 */
export default function AiUsageCard() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    axios
      .get(`${serverBaseAddress}/api/ai/usage`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || "Could not load the AI usage"));
  }, []);

  if (error) return <Alert severity="warning" sx={{ mb: 1.5 }}>{error}</Alert>;
  if (!data) return <LinearProgress sx={{ mb: 1.5 }} />;

  const c = data.credits;
  const m = data.this_month;
  const usedShare = c.bought ? Math.min(100, (c.used / c.bought) * 100) : 0;

  return (
    <Paper variant="outlined" sx={{ p: { xs: 1, sm: 1.5 }, mb: 1.5 }}>
      <Box display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1} mb={1}>
        <Box display="flex" alignItems="center" gap={1}>
          <SmartToyIcon color="primary" fontSize="small" />
          <Typography fontWeight={700}>Claude AI usage</Typography>
          <Chip size="small" label="Admin" variant="outlined" />
        </Box>
        <Box display="flex" gap={1}>
          <Button size="small" onClick={() => navigate("/quotation_settings?tab=ai")}>
            Credits
          </Button>
          <Button size="small" onClick={() => navigate("/ai_compare")}>
            Claude vs local
          </Button>
        </Box>
      </Box>

      {data.warnings.map((w) => (
        <Alert key={w} severity={/expire|low/i.test(w) ? "error" : "info"} sx={{ mb: 1, py: 0 }}>
          {w}
        </Alert>
      ))}

      <Grid container spacing={1.5}>
        <Grid item xs={6} sm={4} md={2}>
          <Figure
            label="Credits left (est.)"
            value={usd(c.left)}
            color={c.left !== null && c.left < 5 ? "error.main" : "success.main"}
            hint={c.since ? `Credits entered ${usd(c.bought)} minus the cost Lab Bee logged since ${c.since}` : "Enter the credits bought in Quotation Settings"}
          />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <Figure label="Next expiry" value={c.next_expiry ? `${c.next_expiry} (${c.days_to_expiry} d)` : "–"} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <Figure label="Cost this month" value={usd(m.cost_usd)} hint={`${m.calls} AI calls`} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <Figure label="Tokens this month" value={`${num(m.input_tokens)} in`} hint={`${num(m.output_tokens)} output tokens`} />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <Figure
            label="Per email (30 days)"
            value={usd(data.per_email_30d.avg_cost_usd, 3)}
            hint={`${data.per_email_30d.calls} emails read by the AI in the last 30 days`}
          />
        </Grid>
        <Grid item xs={6} sm={4} md={2}>
          <Figure label="Last months" value={data.months.slice(1, 3).map((x) => usd(x.cost_usd)).join(" · ") || "–"} hint={data.months.slice(1, 3).map((x) => x.month).join(" · ")} />
        </Grid>
      </Grid>

      {c.bought > 0 && <LinearProgress variant="determinate" value={usedShare} sx={{ mt: 1, height: 6, borderRadius: 3 }} color={usedShare > 80 ? "error" : "primary"} />}

      {data.by_feature.length > 0 && (
        <Typography variant="caption" color="text.secondary" component="div" mt={1}>
          This month: {data.by_feature.map((f) => `${f.label} ${usd(f.cost_usd)} (${f.calls})`).join(" · ")}
        </Typography>
      )}
      <Typography variant="caption" color="text.secondary" component="div">
        {data.note}
      </Typography>
    </Paper>
  );
}
