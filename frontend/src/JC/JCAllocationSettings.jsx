import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Collapse,
  IconButton,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import { toast } from "react-toastify";
import SearchBar from "../common/SearchBar";
import { serverBaseAddress } from "../Pages/APIPage";
import { errorText } from "./ReportWorkflow/reportWorkflow";

const keyOf = (v) => String(v || "").trim().toUpperCase().replace(/\s+/g, " ");

/**
 * JC Settings -> Job card allocation: how the allocation board decides who is free,
 * moderately loaded or occupied, and which tests need someone present the whole time.
 */
export default function JCAllocationSettings({ lab = "ts1", onSaved }) {
  const [data, setData] = useState(null);
  const [occupiedAt, setOccupiedAt] = useState("3");
  const [staleDays, setStaleDays] = useState("60");
  const [cats, setCats] = useState(new Set()); // switched-on categories (keys)
  const [tests, setTests] = useState(new Set()); // switched-on test names (keys)
  const [open, setOpen] = useState({});
  const [find, setFind] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    axios
      .get(`${serverBaseAddress}/api/jc-allocation/${lab}/settings`)
      .then((r) => {
        const d = r.data;
        setData(d);
        setOccupiedAt(String(d.occupiedAt));
        setStaleDays(String(d.staleDays));
        setCats(new Set(d.categories.filter((c) => c.needsPresence).map((c) => keyOf(c.category))));
        setTests(new Set(d.categories.flatMap((c) => c.tests.filter((t) => t.needsPresence).map((t) => keyOf(t.name)))));
      })
      .catch((e) => toast.error(errorText(e)));
  }, [lab]);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    if (!data) return [];
    const q = find.trim().toLowerCase();
    if (!q) return data.categories;
    return data.categories
      .map((c) =>
        c.category.toLowerCase().includes(q) ? c : { ...c, tests: c.tests.filter((t) => t.name.toLowerCase().includes(q)) },
      )
      .filter((c) => c.category.toLowerCase().includes(q) || c.tests.length);
  }, [data, find]);

  if (!data) {
    return (
      <Box textAlign="center" py={6}>
        <CircularProgress />
      </Box>
    );
  }
  const canEdit = data.canEdit;
  const toggle = (set, setter, key, on) => {
    const next = new Set(set);
    if (on) next.add(key);
    else next.delete(key);
    setter(next);
  };
  const nameOf = (key, list) => list.find((n) => keyOf(n) === key) || key;
  const allCatNames = data.categories.map((c) => c.category);
  const allTestNames = data.categories.flatMap((c) => c.tests.map((t) => t.name));
  const onCount = cats.size + tests.size;
  // TS2: one list of tests (no categories)
  const flatTests = data.flat
    ? [...new Map(shown.flatMap((c) => c.tests).map((t) => [keyOf(t.name), t])).values()].sort((a, b) => a.name.localeCompare(b.name))
    : [];

  const save = async () => {
    setSaving(true);
    try {
      await axios.put(`${serverBaseAddress}/api/jc-allocation/${lab}/settings`, {
        occupiedAt: Number(occupiedAt),
        staleDays: Number(staleDays),
        presenceCategories: [...cats].map((k) => nameOf(k, allCatNames)),
        presenceTests: [...tests].map((k) => nameOf(k, allTestNames)),
      });
      toast.success("Saved");
      load();
      onSaved?.();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        The allocation board counts the running tests each person started: none is <b>Free</b>, fewer than the number below is{" "}
        <b>Moderately loaded</b>, that many or more is <b>Occupied</b>. A running test that needs someone present the whole time
        makes the person who started it Occupied on its own.
      </Alert>

      <Card variant="outlined">
        <CardContent>
          <Typography fontWeight={700} mb={1.5}>
            Numbers
          </Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              size="small"
              type="number"
              label="Occupied at (running tests)"
              value={occupiedAt}
              onChange={(e) => setOccupiedAt(e.target.value)}
              disabled={!canEdit}
              inputProps={{ min: 1, max: 50 }}
              helperText="Running tests started by the person"
            />
            <TextField
              size="small"
              type="number"
              label="Stale after (days)"
              value={staleDays}
              onChange={(e) => setStaleDays(e.target.value)}
              disabled={!canEdit}
              inputProps={{ min: 7, max: 3650 }}
              helperText="No test started / ended in this many days: not counted as workload"
            />
          </Stack>
        </CardContent>
      </Card>

      <Card variant="outlined">
        <CardContent>
          <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} spacing={1} mb={1}>
            <Box flex={1}>
              <Typography fontWeight={700}>Tests that need someone present</Typography>
              <Typography variant="body2" color="text.secondary">
                {data.flat
                  ? `Turn on the ${data.lab} tests that need someone there till the end.`
                  : "Turn on a whole category, or single tests in it (IP / water tests and others that need someone there till the end)."}
              </Typography>
            </Box>
            <Chip size="small" label={`${onCount} on`} />
          </Stack>
          <Box mb={1}>
            <SearchBar placeholder="Find a test or category" searchInputText={find} onChangeOfSearchInput={(e) => setFind(e.target.value)} onClearSearchInput={() => setFind("")} />
          </Box>
          {data.flat &&
            flatTests.map((t) => {
              const tk = keyOf(t.name);
              return (
                <Stack key={tk} direction="row" alignItems="center" spacing={1} sx={{ py: 0.25, borderBottom: "1px solid", borderColor: "divider" }}>
                  <Typography variant="body2" flex={1}>
                    {t.name}
                  </Typography>
                  <Switch size="small" checked={tests.has(tk)} disabled={!canEdit} onChange={(e) => toggle(tests, setTests, tk, e.target.checked)} />
                </Stack>
              );
            })}
          {!data.flat && shown.map((c) => {
            const ck = keyOf(c.category);
            const catOn = cats.has(ck);
            const testsOn = c.tests.filter((t) => tests.has(keyOf(t.name))).length;
            const expanded = !!open[c.category] || !!find.trim();
            return (
              <Box key={c.category} sx={{ borderBottom: "1px solid", borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                <Stack direction="row" alignItems="center" spacing={1} sx={{ py: 0.75 }}>
                  <IconButton size="small" onClick={() => setOpen({ ...open, [c.category]: !open[c.category] })} disabled={!c.tests.length}>
                    {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                  </IconButton>
                  <Box flex={1} minWidth={0}>
                    <Typography variant="body2" fontWeight={600}>
                      {c.category}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {c.tests.length} test{c.tests.length === 1 ? "" : "s"}
                      {catOn ? " · all need presence" : testsOn ? ` · ${testsOn} need presence` : ""}
                    </Typography>
                  </Box>
                  <Tooltip title="Every test of this category needs someone present">
                    <Switch size="small" checked={catOn} disabled={!canEdit} onChange={(e) => toggle(cats, setCats, ck, e.target.checked)} />
                  </Tooltip>
                </Stack>
                <Collapse in={expanded}>
                  <Box pl={5} pb={1}>
                    {c.tests.map((t) => {
                      const tk = keyOf(t.name);
                      return (
                        <Stack key={t.name} direction="row" alignItems="center" spacing={1}>
                          <Typography variant="body2" flex={1}>
                            {t.name}
                          </Typography>
                          <Switch
                            size="small"
                            checked={catOn || tests.has(tk)}
                            disabled={!canEdit || catOn}
                            onChange={(e) => toggle(tests, setTests, tk, e.target.checked)}
                          />
                        </Stack>
                      );
                    })}
                  </Box>
                </Collapse>
              </Box>
            );
          })}
          {(data.flat ? !flatTests.length : !shown.length) && (
            <Typography variant="body2" color="text.secondary" py={1}>
              No tests found.
            </Typography>
          )}
        </CardContent>
      </Card>

      {canEdit ? (
        <Box>
          <Button variant="contained" onClick={save} disabled={saving}>
            Save
          </Button>
        </Box>
      ) : (
        <Alert severity="info">Only the Lab Manager or Administration can change these settings.</Alert>
      )}
    </Stack>
  );
}
