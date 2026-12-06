/**
 * Graph Maker: a test graph from a data logger / chamber controller file (CSV or Excel), drawn the
 * way the lab's reports show them (an Excel line chart: channels as coloured lines, the legend on
 * top, light horizontal grid lines, the date and time turned upright along the bottom), and saved as
 * a PNG for the report.
 *
 * Used on its own page (download the PNG) and in the report builder's Graphs step (onUse adds the
 * PNG to the report straight away).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Slider,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import DownloadIcon from "@mui/icons-material/Download";
import AddPhotoAlternateIcon from "@mui/icons-material/AddPhotoAlternate";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import { Chart, LineController, LineElement, PointElement, LinearScale, Legend, Title } from "chart.js";
import { toast } from "react-toastify";
import {
  LABEL_FORMATS,
  ROW_NUMBER,
  analyseSheet,
  buildData,
  formatNumber,
  formatTime,
  guessSeries,
  guessX,
  numberOf,
  readWorkbook,
  thin,
} from "./graphData";

Chart.register(LineController, LineElement, PointElement, LinearScale, Legend, Title);

// Excel's line colours, in its order
const COLOURS = ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47", "#264478", "#9E480E", "#636363", "#997300"];
const GREY = "#595959";
const GRID = "#D9D9D9";
const FONT = "Calibri, Carlito, 'Segoe UI', Arial, sans-serif";

// Picture sizes (drawn twice as large for a sharp print)
const SIZES = {
  portrait: { label: "Portrait page (as in our reports)", width: 1140, height: 630, labels: 45 },
  landscape: { label: "Landscape page", width: 1500, height: 720, labels: 60 },
  half: { label: "Half page", width: 1000, height: 480, labels: 35 },
};

// White behind the chart (a PNG is see-through otherwise)
const whiteBackground = {
  id: "whiteBackground",
  beforeDraw: (chart) => {
    const { ctx } = chart;
    ctx.save();
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, chart.width, chart.height);
    ctx.restore();
  },
};

const baseName = (name) => String(name || "graph").replace(/\.[^.]+$/, "");

export default function GraphMaker({ onUse, useLabel = "Add to the report" }) {
  const [file, setFile] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [reading, setReading] = useState(false);
  const [dayOrder, setDayOrder] = useState("auto");
  const [axis, setAxis] = useState({ x: ROW_NUMBER, clock: null });
  const [series, setSeries] = useState([]); // [{ index, name, colour, on }]
  const [style, setStyle] = useState({
    size: "portrait",
    labels: SIZES.portrait.labels,
    format: "DD/MM/YY HH:mm",
    lineWidth: 2.5,
    title: "",
    xTitle: "",
    yTitle: "",
    yMin: "",
    yMax: "",
    yStep: "",
  });
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  const rows = sheets[sheetIdx]?.rows || [];
  const analysis = useMemo(() => (rows.length ? analyseSheet(rows, dayOrder) : null), [rows, dayOrder]);
  const columns = useMemo(() => analysis?.columns || [], [analysis]);

  // New sheet / date order: guess the X axis and the lines again
  useEffect(() => {
    if (!analysis || analysis.start < 0) return;
    const g = guessX(analysis.columns);
    setAxis(g);
    const picked = guessSeries(analysis.columns, g.x);
    setSeries(
      analysis.columns
        .filter((c) => c.type === "number" && c.index !== g.x)
        .map((c) => {
          const n = picked.indexOf(c.index);
          return { index: c.index, name: c.name, colour: COLOURS[(n >= 0 ? n : 0) % COLOURS.length], on: n >= 0 };
        })
    );
  }, [analysis]);

  // the data is read again only when the columns change, not on a new name or colour
  const seriesKey = series.map((s) => s.index).join(",");
  const data = useMemo(() => {
    const idx = seriesKey ? seriesKey.split(",").map(Number) : [];
    if (!analysis || analysis.start < 0 || !idx.length) return null;
    return buildData(rows, analysis, axis, idx);
  }, [rows, analysis, axis, seriesKey]);
  const count = data?.xs.length || 0;

  const [rangeRaw, setRange] = useState([0, 0]);
  useEffect(() => {
    setRange([0, Math.max(0, count - 1)]);
  }, [count]);
  // kept inside the readings while a new file is being taken in
  const range = useMemo(() => [Math.min(rangeRaw[0], Math.max(0, count - 1)), Math.min(rangeRaw[1], Math.max(0, count - 1))], [rangeRaw, count]);

  const isTime = data?.kind === "time";
  const xLabel = (v) => (isTime ? formatTime(v, style.format, data.xs[range[0]]) : formatNumber(v));
  const shown = useMemo(() => series.filter((s) => s.on && s.index !== axis.x), [series, axis.x]);

  // Each line's lowest / highest / average in the chosen range
  const stats = useMemo(() => {
    if (!data) return {};
    const out = {};
    for (const s of series) {
      const ys = data.ys[s.index] || [];
      let lo = Infinity;
      let hi = -Infinity;
      let sum = 0;
      let n = 0;
      for (let i = range[0]; i <= range[1] && i < ys.length; i += 1) {
        const y = ys[i];
        if (y == null) continue;
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
        sum += y;
        n += 1;
      }
      out[s.index] = n ? { lo, hi, avg: sum / n } : null;
    }
    return out;
  }, [data, series, range]);

  // Draw the chart again on every change
  useEffect(() => {
    chartRef.current?.destroy();
    chartRef.current = null;
    if (!data || !count || !shown.length || !canvasRef.current) return undefined;
    const size = SIZES[style.size];
    const [a, b] = range;
    const xs = data.xs.slice(a, b + 1);
    const min = xs[0];
    const max = xs[xs.length - 1];
    const font = { family: FONT, size: 14 };
    const yMin = numberOf(style.yMin);
    const yMax = numberOf(style.yMax);
    const yStep = numberOf(style.yStep);
    const labelCount = Math.max(2, Math.round(style.labels));

    const canvas = canvasRef.current;
    canvas.width = size.width;
    canvas.height = size.height;
    chartRef.current = new Chart(canvas, {
      type: "line",
      data: {
        datasets: shown.map((s) => ({
          label: s.name,
          data: thin(xs, data.ys[s.index].slice(a, b + 1)),
          borderColor: s.colour,
          backgroundColor: s.colour,
          borderWidth: style.lineWidth,
          pointRadius: 0,
          pointStyle: "line",
          tension: 0,
          spanGaps: true,
        })),
      },
      options: {
        responsive: false,
        animation: false,
        devicePixelRatio: 2,
        events: [],
        layout: { padding: { top: 6, right: 28, bottom: 6, left: 6 } },
        plugins: {
          legend: {
            position: "top",
            labels: { usePointStyle: true, pointStyle: "line", pointStyleWidth: 40, color: GREY, font: { ...font, size: 15 }, padding: 14 },
          },
          title: { display: !!style.title.trim(), text: style.title.trim(), color: GREY, font: { family: FONT, size: 20, weight: "normal" }, padding: { top: 4, bottom: 4 } },
          tooltip: { enabled: false },
          // the dashboards register chartjs-plugin-datalabels for every chart in the app: it would
          // write "x: ..., y: ..." on each reading
          datalabels: { display: false },
        },
        scales: {
          x: {
            type: "linear",
            min,
            max,
            grid: { display: false },
            border: { color: GRID },
            title: { display: !!style.xTitle.trim(), text: style.xTitle.trim(), color: GREY, font: { ...font, size: 15, weight: "bold" } },
            ticks: {
              autoSkip: !isTime,
              maxRotation: isTime ? 90 : 0,
              minRotation: isTime ? 90 : 0,
              color: GREY,
              font,
              callback: (v) => (isTime ? formatTime(v, style.format, min) : formatNumber(v)),
            },
            // evenly spaced labels from the first reading to the last, as Excel puts them
            afterBuildTicks: isTime
              ? (scale) => {
                  const step = (max - min) / (labelCount - 1 || 1);
                  scale.ticks = Array.from({ length: labelCount }, (_, i) => ({ value: i === labelCount - 1 ? max : min + i * step }));
                }
              : undefined,
          },
          y: {
            min: yMin ?? undefined,
            max: yMax ?? undefined,
            beginAtZero: yMin == null,
            grace: yMax == null ? "10%" : 0,
            grid: { color: GRID },
            border: { display: false },
            title: { display: !!style.yTitle.trim(), text: style.yTitle.trim(), color: GREY, font: { ...font, size: 15, weight: "bold" } },
            ticks: { color: GREY, font, padding: 8, ...(yStep ? { stepSize: yStep } : {}) },
          },
        },
      },
      plugins: [whiteBackground],
    });
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [data, count, shown, style, range, isTime]);

  const open = async (f) => {
    if (!f) return;
    if (!/\.(csv|txt|tsv|xlsx|xlsm|xls|ods)$/i.test(f.name)) {
      toast.error("Choose a CSV or Excel file (.csv, .xlsx, .xls)");
      return;
    }
    setReading(true);
    try {
      const list = await readWorkbook(f);
      if (!list.length) throw new Error("The file has no data");
      // the first sheet that has a table of readings
      const first = Math.max(0, list.findIndex((s) => analyseSheet(s.rows).start >= 0));
      setFile(f);
      setSheets(list);
      setSheetIdx(first);
    } catch (err) {
      toast.error(`Could not read ${f.name}: ${err.message || err}`);
    } finally {
      setReading(false);
    }
  };

  const pngFile = async () => {
    const chart = chartRef.current;
    if (!chart) throw new Error("There is no graph to save");
    const blob = await (await fetch(chart.toBase64Image("image/png", 1))).blob();
    return new File([blob], `${baseName(file?.name)}.png`, { type: "image/png" });
  };
  const download = async () => {
    try {
      const f = await pngFile();
      const url = URL.createObjectURL(f);
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      toast.error(err.message || String(err));
    }
  };
  const use = async () => {
    setSaving(true);
    try {
      await onUse(await pngFile());
    } catch (err) {
      toast.error(err.message || String(err));
    } finally {
      setSaving(false);
    }
  };

  const setLine = (index, patch) => setSeries(series.map((s) => (s.index === index ? { ...s, ...patch } : s)));
  const setStyleOf = (key) => (e) => setStyle({ ...style, [key]: e.target.value });
  const xChoices = [{ index: ROW_NUMBER, name: "Reading number (1, 2, 3 ...)" }, ...columns.filter((c) => c.type !== "text")];
  const clockChoices = columns.filter((c) => c.type === "clock" || c.type === "time");
  const xType = columns.find((c) => c.index === axis.x)?.type;

  const uploadButton = (
    <Button variant={file ? "outlined" : "contained"} component="label" startIcon={reading ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon />} disabled={reading}>
      {reading ? "Reading..." : file ? "Choose another file" : "Choose a CSV or Excel file"}
      <input
        hidden
        type="file"
        accept=".csv,.txt,.tsv,.xlsx,.xlsm,.xls,.ods"
        onChange={(e) => {
          open(e.target.files?.[0]).finally(() => {
            e.target.value = "";
          });
        }}
      />
    </Button>
  );

  if (!file) {
    return (
      <Paper
        variant="outlined"
        sx={{ p: 4, textAlign: "center", borderStyle: "dashed" }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          open(e.dataTransfer.files?.[0]);
        }}
      >
        <Typography variant="h6" gutterBottom>
          Make a test graph from the logged data
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Drop the data logger or chamber file here, or choose it. One column with the date and time (or a date column and a time column), and one
          column per channel (CH0, CH1 ...). Lines of text above the table are skipped.
        </Typography>
        {uploadButton}
      </Paper>
    );
  }

  const noTable = analysis && analysis.start < 0;

  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={4}>
        <Stack spacing={2}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography variant="subtitle2" gutterBottom>
              1. Data
            </Typography>
            <Typography variant="body2" sx={{ mb: 1, wordBreak: "break-all" }}>
              {file.name}
              {count ? ` · ${count.toLocaleString()} readings` : ""}
            </Typography>
            <Stack spacing={1.5}>
              {uploadButton}
              {sheets.length > 1 && (
                <FormControl size="small" fullWidth>
                  <InputLabel>Sheet</InputLabel>
                  <Select label="Sheet" value={sheetIdx} onChange={(e) => setSheetIdx(e.target.value)}>
                    {sheets.map((s, i) => (
                      <MenuItem key={s.name} value={i}>
                        {s.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
              {!noTable && (
                <>
                  <FormControl size="small" fullWidth>
                    <InputLabel>Along the bottom</InputLabel>
                    <Select label="Along the bottom" value={axis.x} onChange={(e) => setAxis({ x: e.target.value, clock: null })}>
                      {xChoices.map((c) => (
                        <MenuItem key={c.index} value={c.index}>
                          {c.name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  {xType === "date" && (
                    <FormControl size="small" fullWidth>
                      <InputLabel>Time column</InputLabel>
                      <Select label="Time column" value={axis.clock ?? ""} onChange={(e) => setAxis({ ...axis, clock: e.target.value === "" ? null : e.target.value })}>
                        <MenuItem value="">None (dates only)</MenuItem>
                        {clockChoices.map((c) => (
                          <MenuItem key={c.index} value={c.index}>
                            {c.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  )}
                  {isTime && (
                    <FormControl size="small" fullWidth>
                      <InputLabel>Dates in the file</InputLabel>
                      <Select label="Dates in the file" value={dayOrder} onChange={(e) => setDayOrder(e.target.value)}>
                        <MenuItem value="auto">Find out ({analysis?.dayFirst ? "day first" : "month first"})</MenuItem>
                        <MenuItem value="day">Day first (03/11 = 3 Nov)</MenuItem>
                        <MenuItem value="month">Month first (11/03 = 3 Nov)</MenuItem>
                      </Select>
                    </FormControl>
                  )}
                </>
              )}
            </Stack>
          </Paper>

          {!noTable && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="subtitle2" gutterBottom>
                2. Lines
              </Typography>
              {!series.length && <Alert severity="warning">No columns of numbers found.</Alert>}
              <Stack spacing={1}>
                {series.map((s) => {
                  const st = stats[s.index];
                  return (
                    <Stack key={s.index} direction="row" spacing={1} alignItems="center">
                      <Checkbox size="small" checked={s.on} onChange={(e) => setLine(s.index, { on: e.target.checked })} sx={{ p: 0.5 }} />
                      <Tooltip title="Line colour">
                        <Box
                          component="input"
                          type="color"
                          value={s.colour}
                          onChange={(e) => setLine(s.index, { colour: e.target.value })}
                          sx={{ width: 28, height: 28, p: 0, border: "none", background: "none", cursor: "pointer", flexShrink: 0 }}
                        />
                      </Tooltip>
                      <TextField size="small" value={s.name} onChange={(e) => setLine(s.index, { name: e.target.value })} sx={{ flex: 1 }} inputProps={{ "aria-label": "Name in the legend" }} />
                      <Typography variant="caption" color="text.secondary" sx={{ width: 92, flexShrink: 0, lineHeight: 1.2 }}>
                        {st ? `${formatNumber(st.lo)} to ${formatNumber(st.hi)}` : "no numbers"}
                        {st && (
                          <>
                            <br />
                            avg {formatNumber(Math.round(st.avg * 100) / 100)}
                          </>
                        )}
                      </Typography>
                    </Stack>
                  );
                })}
              </Stack>
            </Paper>
          )}

          {!noTable && count > 1 && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack direction="row" alignItems="center">
                <Typography variant="subtitle2" sx={{ flex: 1 }}>
                  3. Part of the log
                </Typography>
                <Button size="small" startIcon={<RestartAltIcon />} onClick={() => setRange([0, count - 1])} disabled={range[0] === 0 && range[1] === count - 1}>
                  All
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                For one batch out of a longer log, or to leave out readings before the start or after the end.
              </Typography>
              <Box sx={{ px: 1.5 }}>
                <Slider
                  value={range}
                  min={0}
                  max={count - 1}
                  onChange={(_, v) => setRange(v)}
                  valueLabelDisplay="auto"
                  valueLabelFormat={(i) => (isTime ? formatTime(data.xs[i], "DD-MM-YYYY HH:mm") : formatNumber(data.xs[i]))}
                  disableSwap
                />
              </Box>
              <Typography variant="body2">
                {isTime ? formatTime(data.xs[range[0]], "DD-MM-YYYY HH:mm") : formatNumber(data.xs[range[0]])} to{" "}
                {isTime ? formatTime(data.xs[range[1]], "DD-MM-YYYY HH:mm") : formatNumber(data.xs[range[1]])} ({(range[1] - range[0] + 1).toLocaleString()} readings)
              </Typography>
            </Paper>
          )}

          {!noTable && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="subtitle2" gutterBottom>
                4. Look
              </Typography>
              <Stack spacing={1.5}>
                <FormControl size="small" fullWidth>
                  <InputLabel>Size</InputLabel>
                  <Select label="Size" value={style.size} onChange={(e) => setStyle({ ...style, size: e.target.value, labels: SIZES[e.target.value].labels })}>
                    {Object.entries(SIZES).map(([id, s]) => (
                      <MenuItem key={id} value={id}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                {isTime && (
                  <>
                    <FormControl size="small" fullWidth>
                      <InputLabel>Time labels</InputLabel>
                      <Select label="Time labels" value={style.format} onChange={setStyleOf("format")}>
                        {LABEL_FORMATS.map((f) => (
                          <MenuItem key={f.id} value={f.id}>
                            {f.label}
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Number of time labels: {style.labels}
                      </Typography>
                      <Slider size="small" value={style.labels} min={5} max={80} onChange={(_, v) => setStyle({ ...style, labels: v })} />
                    </Box>
                  </>
                )}
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Line thickness: {style.lineWidth}
                  </Typography>
                  <Slider size="small" value={style.lineWidth} min={1} max={5} step={0.5} onChange={(_, v) => setStyle({ ...style, lineWidth: v })} />
                </Box>
                <Stack direction="row" spacing={1}>
                  <TextField size="small" label="Lowest" placeholder="auto" value={style.yMin} onChange={setStyleOf("yMin")} />
                  <TextField size="small" label="Highest" placeholder="auto" value={style.yMax} onChange={setStyleOf("yMax")} />
                  <TextField size="small" label="Step" placeholder="auto" value={style.yStep} onChange={setStyleOf("yStep")} />
                </Stack>
                <Divider />
                <TextField size="small" label="Title above the graph (optional)" value={style.title} onChange={setStyleOf("title")} />
                <TextField size="small" label="Left side title (optional)" placeholder="e.g. Temperature (°C)" value={style.yTitle} onChange={setStyleOf("yTitle")} />
                <TextField size="small" label="Bottom title (optional)" placeholder="e.g. Date & Time" value={style.xTitle} onChange={setStyleOf("xTitle")} />
              </Stack>
            </Paper>
          )}
        </Stack>
      </Grid>

      <Grid item xs={12} md={8}>
        <Paper variant="outlined" sx={{ p: 2, position: { md: "sticky" }, top: { md: 16 } }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
            <Typography variant="subtitle2" sx={{ flex: 1 }}>
              Graph
            </Typography>
            <Button variant="outlined" startIcon={<DownloadIcon />} onClick={download} disabled={!shown.length || !count}>
              Download PNG
            </Button>
            {onUse && (
              <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <AddPhotoAlternateIcon />} onClick={use} disabled={saving || !shown.length || !count}>
                {useLabel}
              </Button>
            )}
          </Stack>
          {noTable && (
            <Alert severity="warning">
              No table of readings found in this {sheets.length > 1 ? "sheet" : "file"}: it needs rows with a time (or a number) and at least one reading each.
            </Alert>
          )}
          {!noTable && !shown.length && <Alert severity="info">Tick at least one line.</Alert>}
          {!noTable && shown.length > 0 && count === 0 && <Alert severity="warning">No readings with a value along the bottom. Choose another column there.</Alert>}
          <Box sx={{ display: !noTable && shown.length && count ? "block" : "none", border: "1px solid", borderColor: "divider", "& canvas": { width: "100% !important", height: "auto !important", display: "block" } }}>
            <canvas ref={canvasRef} />
          </Box>
          {!noTable && count > 0 && shown.length > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
              {xLabel(data.xs[range[0]])} to {xLabel(data.xs[range[1]])}. The picture is saved at {SIZES[style.size].width * 2} × {SIZES[style.size].height * 2} pixels.
            </Typography>
          )}
        </Paper>
      </Grid>
    </Grid>
  );
}
