import { useCallback, useEffect, useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import {
  Alert,
  Box,
  Button,
  Chip,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Paper,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import AddPhotoAlternateIcon from "@mui/icons-material/AddPhotoAlternate";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import DeleteIcon from "@mui/icons-material/Delete";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import UnfoldLessIcon from "@mui/icons-material/UnfoldLess";
import UnfoldMoreIcon from "@mui/icons-material/UnfoldMore";
import VerticalAlignTopIcon from "@mui/icons-material/VerticalAlignTop";
import VerticalAlignBottomIcon from "@mui/icons-material/VerticalAlignBottom";
import FormatAlignLeftIcon from "@mui/icons-material/FormatAlignLeft";
import FormatAlignCenterIcon from "@mui/icons-material/FormatAlignCenter";
import FormatAlignRightIcon from "@mui/icons-material/FormatAlignRight";
import { toast } from "react-toastify";
import { errorText } from "./reportWorkflow";
import { PHASES, deletePhoto, listPhotos, photoThumb, preparePhoto, reorderPhotos, updatePhoto, uploadPhotos } from "./reportPhotos";
import {
  FAMILIES,
  PAGE_BREAKS,
  batchOfGroup,
  groupTitle,
  pageBreaksOf,
  photoModeOf,
  placesOffered,
  placesShown,
  samplesOf,
} from "../../Reports/reportLayouts";
import SectionCard from "../../components/ReportConfig/SectionCard";

function Thumb({ id }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    photoThumb(id)
      .then((u) => live && setSrc(u))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <Box sx={{ width: "100%", height: 110, bgcolor: "#eef2f6", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", borderRadius: 1 }}>
      {src ? <img src={src} alt="" style={{ maxWidth: "100%", maxHeight: 110, objectFit: "contain" }} /> : null}
    </Box>
  );
}

// a field that saves when it loses focus
function SaveField({ value, label, onSave, placeholder, sx }) {
  const [v, setV] = useState(value || "");
  useEffect(() => setV(value || ""), [value]);
  return (
    <TextField
      size="small"
      fullWidth
      label={label}
      placeholder={placeholder}
      value={v}
      sx={sx}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== (value || "") && onSave(v)}
      onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
      InputProps={{ sx: { fontSize: 13 } }}
      InputLabelProps={{ sx: { fontSize: 13 } }}
    />
  );
}

const zoneId = (phase, group) => `${phase}@@${group ?? "*"}`;

const toggleSx = { py: 0.25, px: 0.75, "& svg": { fontSize: 16 } };

// Where a photo's label prints: above or below it, at the left, centre or right
function LabelPosition({ place = "top", align = "center", onChange }) {
  return (
    <Stack direction="row" spacing={0.5} justifyContent="space-between">
      <ToggleButtonGroup size="small" exclusive value={place} onChange={(e, v) => v && onChange({ labelPlace: v })}>
        <ToggleButton value="top" sx={toggleSx} title="Label above the photo">
          <VerticalAlignTopIcon />
        </ToggleButton>
        <ToggleButton value="bottom" sx={toggleSx} title="Label below the photo">
          <VerticalAlignBottomIcon />
        </ToggleButton>
      </ToggleButtonGroup>
      <ToggleButtonGroup size="small" exclusive value={align} onChange={(e, v) => v && onChange({ labelAlign: v })}>
        <ToggleButton value="left" sx={toggleSx} title="At the left">
          <FormatAlignLeftIcon />
        </ToggleButton>
        <ToggleButton value="center" sx={toggleSx} title="In the centre">
          <FormatAlignCenterIcon />
        </ToggleButton>
        <ToggleButton value="right" sx={toggleSx} title="At the right">
          <FormatAlignRightIcon />
        </ToggleButton>
      </ToggleButtonGroup>
    </Stack>
  );
}

// The label as it prints, in the photo's card
const LabelLine = ({ p }) =>
  p.label ? (
    <Typography variant="caption" component="div" noWrap title={p.label} sx={{ fontWeight: 700, textAlign: p.labelAlign || "center", my: 0.25 }}>
      {p.label}
    </Typography>
  ) : null;

// Which sections / places are made small, kept for the browser session per report
const useCollapsed = (testDetailId) => {
  const key = `lb-photos-small-${testDetailId}`;
  const [small, setSmall] = useState(() => {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
    } catch {
      return new Set();
    }
  });
  const save = (next) => {
    setSmall(next);
    try {
      sessionStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // not kept: only for this visit
    }
  };
  const toggle = (k) => {
    const next = new Set(small);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    save(next);
  };
  return { small, toggle, setAll: (keys) => save(new Set(keys)) };
};

// The label for the next photos added, and where labels print by default
const LABEL_POS_KEY = "lb-photo-label-position";
const savedLabelPos = () => {
  try {
    return { place: "top", align: "center", ...JSON.parse(localStorage.getItem(LABEL_POS_KEY) || "{}") };
  } catch {
    return { place: "top", align: "center" };
  }
};

/**
 * The report's photos (Appendix A), kept on the server. Sample wise: each sample, batch or ESS
 * stage has its own places (Before / Setup / the axes for vibration / During / After, chosen with
 * the chips), printed under its heading. All together: the places once, with an optional group
 * per photo. Drag to order or to move a photo; each photo has a label (e.g. its sample serial
 * number, printed above or below it, left / centre / right), a caption and a size (half width =
 * two per row, or full width). A label typed beside "Add photos" goes on every photo added there.
 * Sections and places can be made small to keep the page short.
 */
export default function PhotoManager({ testDetailId, content, onContent, onChanged }) {
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(null); // { done, total, text }
  const [notes, setNotes] = useState([]);
  const [newSample, setNewSample] = useState("");
  const [uploadLabels, setUploadLabels] = useState({}); // zone id -> label for the next photos added there
  const [labelPos, setLabelPos] = useState(savedLabelPos);
  const { small, toggle, setAll } = useCollapsed(testDetailId);
  const mode = photoModeOf(content);
  const perTest = FAMILIES[content?.family]?.photoGroups === "test";
  const samples = samplesOf(content, photos);
  const changeLabelPos = (patch) => {
    const next = { ...labelPos, ...patch };
    setLabelPos(next);
    try {
      localStorage.setItem(LABEL_POS_KEY, JSON.stringify(next));
    } catch {
      // kept for this visit only
    }
  };

  const load = useCallback(() => {
    if (!testDetailId) return;
    listPhotos(testDetailId)
      .then((list) => setPhotos(list.filter((p) => p.phase !== "graph")))
      .catch((e) => toast.error(errorText(e, "Could not load the photos")));
  }, [testDetailId]);
  useEffect(() => {
    load();
  }, [load]);
  const changed = (next) => {
    setPhotos(next);
    onChanged?.();
  };

  const add = async (fileList, phase, group) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const prepared = [];
    const issues = [];
    setBusy({ done: 0, total: files.length, text: "Preparing" });
    for (const [i, f] of files.entries()) {
      try {
        const p = await preparePhoto(f);
        prepared.push(p);
        if (p.small) issues.push(`${f.name}: small photo (${p.width}×${p.height}) - fine at half width, may look blurred at full width`);
      } catch (err) {
        issues.push(err.message);
      }
      setBusy({ done: i + 1, total: files.length, text: "Preparing" });
    }
    try {
      if (prepared.length) {
        setBusy({ done: 0, total: prepared.length, text: "Uploading" });
        const label = (uploadLabels[zoneId(phase, group)] || "").trim();
        await uploadPhotos(
          testDetailId,
          prepared,
          { phase, group: group || "", label, labelPlace: labelPos.place, labelAlign: labelPos.align },
          (done, total) => setBusy({ done, total, text: "Uploading" })
        );
        const shrunk = prepared.filter((p) => p.resized).length;
        toast.success(`${prepared.length} photo${prepared.length > 1 ? "s" : ""} added${shrunk ? ` (${shrunk} large ones made smaller)` : ""}`);
      }
    } catch (err) {
      toast.error(errorText(err, "Could not upload the photos"));
    } finally {
      setBusy(null);
      setNotes(issues);
      load();
      onChanged?.();
    }
  };

  const save = async (p, patch) => {
    try {
      const next = await updatePhoto(p.id, patch);
      changed(photos.map((x) => (x.id === p.id ? next : x)));
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const remove = async (p) => {
    if (!window.confirm("Remove this photo from the report?")) return;
    try {
      await deletePhoto(p.id);
      changed(photos.filter((x) => x.id !== p.id));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  // the groups shown, in print order ("" = photos not given to a sample)
  const groupKeys = mode === "sample" ? ["", ...samples] : [null];
  const inZone = (list, phase, group) => list.filter((p) => p.phase === phase && (group === null || (p.group || "").trim() === group));

  const onDragEnd = async ({ source, destination }) => {
    if (!destination) return;
    const lists = {};
    for (const [phase] of PHASES) for (const g of groupKeys) lists[zoneId(phase, g)] = inZone(photos, phase, g);
    const [toPhase, toGroup] = destination.droppableId.split("@@");
    const [fromPhase] = source.droppableId.split("@@");
    const [moved] = lists[source.droppableId].splice(source.index, 1);
    lists[destination.droppableId].splice(destination.index, 0, { ...moved, phase: toPhase, ...(mode === "sample" ? { group: toGroup } : {}) });
    const next = PHASES.flatMap(([phase]) => groupKeys.flatMap((g) => lists[zoneId(phase, g)])).map((p, i) => ({ ...p, order: (i + 1) * 10 }));
    changed(next);
    try {
      for (const phase of new Set([toPhase, fromPhase])) {
        const items = next.filter((p) => p.phase === phase).map((p) => (mode === "sample" ? { id: p.id, group: p.group || "" } : { id: p.id }));
        if (items.length) await reorderPhotos(testDetailId, phase, items);
      }
    } catch (err) {
      toast.error(errorText(err));
      load();
    }
  };

  // ---- the list of samples / batches ----
  const setSamples = (list) => onContent({ photoSamples: list });
  const addSample = () => {
    const name = newSample.trim();
    if (!name) return;
    if (!samples.includes(name)) setSamples([...samples, name]);
    setNewSample("");
  };
  const moveSample = (i, d) => {
    const list = [...samples];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setSamples(list);
  };
  // photos and graphs of the sample keep following it
  const regroup = async (from, to) => {
    const all = await listPhotos(testDetailId);
    await Promise.all(all.filter((p) => (p.group || "").trim() === from).map((p) => updatePhoto(p.id, { group: to })));
    load();
    onChanged?.();
  };
  const renameSample = async (from, to) => {
    const name = to.trim();
    // a batch keeps its group (its test row); only its printed title changes
    const batchId = batchOfGroup(from);
    if (batchId != null) {
      if (name && name !== groupTitle(content, from)) onContent({ batchTitles: { ...(content?.batchTitles || {}), [batchId]: name } });
      return;
    }
    if (!name || samples.includes(name)) return;
    const { [from]: places, ...otherPlaces } = content?.photoPlaces || {};
    onContent({ photoSamples: samples.map((s) => (s === from ? name : s)), ...(places ? { photoPlaces: { ...otherPlaces, [name]: places } } : {}) });
    try {
      await regroup(from, name);
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const removeSample = async (name) => {
    const count = photos.filter((p) => (p.group || "").trim() === name).length;
    if (count && !window.confirm(`Remove "${name}"? Its ${count} photo(s) stay in the report, without a sample.`)) return;
    setSamples(samples.filter((s) => s !== name));
    try {
      if (count) await regroup(name, "");
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  if (!testDetailId) return <Alert severity="info">Save the job card first.</Alert>;

  // (a plain function, not a component: a component made here would be new on every render and
  // would lose what is being typed or dragged)
  const zoneView = (phase, title, group) => {
    const list = inZone(photos, phase, group);
    const id = zoneId(phase, group);
    const zoneSmall = small.has(`zone:${id}`);
    return (
      <Box key={phase} sx={{ mb: 1.5 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
          <IconButton size="small" onClick={() => toggle(`zone:${id}`)} title={zoneSmall ? "Show the photos" : "Hide the photos"} sx={{ ml: -0.5 }}>
            {zoneSmall ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
          </IconButton>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, cursor: "pointer" }} onClick={() => toggle(`zone:${id}`)}>
            {title}
          </Typography>
          <Chip size="small" label={list.length} sx={{ height: 18 }} />
          <Box sx={{ flex: 1 }} />
          <Tooltip title="Printed with every photo you add here, e.g. a sample serial number. Each photo's label can be changed after.">
            <TextField
              size="small"
              placeholder="Label for new photos, e.g. S/N 001"
              value={uploadLabels[id] || ""}
              onChange={(e) => setUploadLabels((l) => ({ ...l, [id]: e.target.value }))}
              sx={{ width: 230 }}
              InputProps={{ sx: { fontSize: 12, height: 30 } }}
            />
          </Tooltip>
          <Button size="small" component="label" startIcon={<AddPhotoAlternateIcon />} disabled={!!busy}>
            Add photos
            <input
              hidden
              multiple
              type="file"
              accept="image/jpeg,image/png,image/webp,.heic,.heif"
              onChange={(e) => {
                const f = e.target.files;
                add(f, phase, group).finally(() => {
                  e.target.value = "";
                });
              }}
            />
          </Button>
        </Stack>
        {!zoneSmall && (
        <Droppable droppableId={id} direction="horizontal">
          {(drop, snap) => (
            <Box
              ref={drop.innerRef}
              {...drop.droppableProps}
              sx={{
                display: "flex",
                flexWrap: "wrap",
                gap: 1,
                minHeight: 56,
                p: 1,
                borderRadius: 1,
                border: "1px dashed",
                borderColor: snap.isDraggingOver ? "primary.main" : "divider",
                bgcolor: snap.isDraggingOver ? "#eef5ff" : "transparent",
              }}
            >
              {list.length === 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ alignSelf: "center" }}>
                  No photos yet - add them, or drag one here
                </Typography>
              )}
              {list.map((p, i) => (
                <Draggable key={p.id} draggableId={String(p.id)} index={i}>
                  {(drag) => (
                    <Paper ref={drag.innerRef} {...drag.draggableProps} variant="outlined" sx={{ width: 190, p: 1, ...drag.draggableProps.style }}>
                      <Stack direction="row" alignItems="center" sx={{ mb: 0.5 }}>
                        <Box {...drag.dragHandleProps} sx={{ display: "flex", cursor: "grab" }}>
                          <DragIndicatorIcon fontSize="small" color="action" />
                        </Box>
                        <Typography variant="caption" sx={{ flex: 1 }} noWrap title={p.name}>
                          {i + 1}. {p.width}×{p.height}
                        </Typography>
                        {Math.max(p.width || 0, p.height || 0) < 700 && (
                          <Tooltip title="Small photo: may look blurred at full width">
                            <Chip size="small" color="warning" label="small" sx={{ height: 18 }} />
                          </Tooltip>
                        )}
                        <IconButton size="small" color="error" onClick={() => remove(p)}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                      {p.labelPlace !== "bottom" && <LabelLine p={p} />}
                      <Thumb id={p.id} />
                      {p.labelPlace === "bottom" && <LabelLine p={p} />}
                      <Stack spacing={0.75} sx={{ mt: 0.75 }}>
                        {group === null && <SaveField label="Group" value={p.group} placeholder="e.g. X-axis" onSave={(v) => save(p, { group: v })} />}
                        <SaveField label="Label" value={p.label} placeholder="e.g. S/N 001" onSave={(v) => save(p, { label: v })} />
                        {p.label && <LabelPosition place={p.labelPlace} align={p.labelAlign} onChange={(patch) => save(p, patch)} />}
                        <SaveField label="Caption" value={p.caption} onSave={(v) => save(p, { caption: v })} />
                        <ToggleButtonGroup size="small" exclusive fullWidth value={p.layout} onChange={(e, v) => v && save(p, { layout: v })}>
                          <ToggleButton value="half" sx={{ py: 0.25, fontSize: 11 }}>
                            Half width
                          </ToggleButton>
                          <ToggleButton value="full" sx={{ py: 0.25, fontSize: 11 }}>
                            Full width
                          </ToggleButton>
                        </ToggleButtonGroup>
                      </Stack>
                    </Paper>
                  )}
                </Draggable>
              ))}
              {drop.placeholder}
            </Box>
          )}
        </Droppable>
        )}
      </Box>
    );
  };
  // Which places this section uses; a place that has photos can't be switched off
  const placeChooser = (group) => {
    const shown = placesShown(content, group, photos).map(([k]) => k);
    const toggle = (k) =>
      onContent({
        photoPlaces: { ...(content?.photoPlaces || {}), [group ?? "*"]: shown.includes(k) ? shown.filter((x) => x !== k) : [...shown, k] },
      });
    return (
      <Stack direction="row" flexWrap="wrap" alignItems="center" useFlexGap spacing={0.75} sx={{ mb: 1.5 }}>
        <Typography variant="caption" color="text.secondary">
          Photos for:
        </Typography>
        {placesOffered(content, group).map(([k, t]) => {
          const inUse = inZone(photos, k, group).length > 0;
          return (
            <Chip
              key={k}
              size="small"
              label={t}
              clickable={!inUse}
              onClick={inUse ? undefined : () => toggle(k)}
              color={shown.includes(k) ? "primary" : "default"}
              variant={shown.includes(k) ? "filled" : "outlined"}
            />
          );
        })}
      </Stack>
    );
  };
  const zones = (group) => (
    <>
      {placeChooser(group)}
      {placesShown(content, group, photos).map(([k, t]) => zoneView(k, t, group))}
    </>
  );

  const free = photos.filter((p) => !(p.group || "").trim());

  // a small section shows how many photos it has, per place
  const summaryOf = (group) => {
    const own = group === null ? photos : photos.filter((p) => (p.group || "").trim() === group);
    if (!own.length) return "no photos";
    const per = PHASES.filter(([k]) => own.some((p) => p.phase === k)).map(([k, t]) => `${t.replace(/:$/, "")} ${own.filter((p) => p.phase === k).length}`);
    return `${own.length} photo${own.length === 1 ? "" : "s"} · ${per.join(" · ")}`;
  };
  const sectionKeys = mode === "phase" ? ["sec:*"] : [...(free.length ? ["sec:"] : []), ...samples.map((s) => `sec:${s}`)];
  const sectionCard = (key) => ({ collapsed: small.has(key), onToggle: () => toggle(key) });

  return (
    <Box>
      <SectionCard
        title="How the photos are arranged"
        subtitle="Any size works: big phone photos are made smaller before upload, and photos are printed without being stretched."
      >
        <ToggleButtonGroup size="small" exclusive value={mode} onChange={(e, v) => v && onContent({ photoMode: v })}>
          <ToggleButton value="sample">{perTest ? "Per test stage" : "Sample / batch wise"}</ToggleButton>
          <ToggleButton value="phase">All together</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
          {mode === "sample"
            ? `Each ${perTest ? "test stage" : "sample or batch"} gets its heading in the report, then the photos of the places you choose under it. Empty places are not printed.`
            : "The places you choose once, for all samples. A photo's group prints as a sub heading."}
        </Typography>
        {mode === "sample" && (
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
            <TextField
              size="small"
              fullWidth
              label={perTest ? "Add a test stage" : "Add a sample or batch"}
              placeholder={perTest ? "e.g. FUNCTIONAL TEST SETUP" : "e.g. Sample Serial Number: 003, Batch 1"}
              value={newSample}
              onChange={(e) => setNewSample(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addSample()}
            />
            <Button variant="outlined" startIcon={<AddIcon />} onClick={addSample} sx={{ whiteSpace: "nowrap" }}>
              Add
            </Button>
          </Stack>
        )}
        <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap spacing={1} sx={{ mt: 1.5 }}>
          <Typography variant="caption" color="text.secondary">
            Labels of new photos print:
          </Typography>
          <LabelPosition place={labelPos.place} align={labelPos.align} onChange={(patch) => changeLabelPos({ place: patch.labelPlace ?? labelPos.place, align: patch.labelAlign ?? labelPos.align })} />
          <Box sx={{ flex: 1 }} />
          {sectionKeys.length > 0 && (
            <>
              <Button size="small" startIcon={<UnfoldLessIcon />} onClick={() => setAll(sectionKeys)}>
                Make all small
              </Button>
              <Button size="small" startIcon={<UnfoldMoreIcon />} onClick={() => setAll([])}>
                Show all
              </Button>
            </>
          )}
        </Stack>
        {busy && (
          <Box sx={{ mt: 1 }}>
            <Typography variant="caption">
              {busy.text} {busy.done} / {busy.total}
            </Typography>
            <LinearProgress variant="determinate" value={(busy.done / Math.max(1, busy.total)) * 100} />
          </Box>
        )}
        {notes.length > 0 && (
          <Alert severity="warning" sx={{ mt: 1 }} onClose={() => setNotes([])}>
            {notes.map((n) => (
              <div key={n}>{n}</div>
            ))}
          </Alert>
        )}
      </SectionCard>

      <SectionCard
        title="Pages"
        subtitle="Where new pages start. Switch one off when it leaves a big empty space: what follows then goes on the same page when it fits. (A page break left in the Word file goes with one Backspace before the heading after it.)"
        summary={
          Object.values(pageBreaksOf(content)).every(Boolean)
            ? "all new pages on"
            : `off: ${PAGE_BREAKS.filter(([k]) => !pageBreaksOf(content)[k]).map(([, l]) => l.replace(/^New page /, "")).join(", ")}`
        }
        {...sectionCard("sec:@pages")}
      >
        <Stack spacing={0.25}>
          {PAGE_BREAKS.filter(([k]) => k !== "stages" || perTest || samples.some((s) => batchOfGroup(s) != null)).map(([k, label, help]) => (
            <FormControlLabel
              key={k}
              control={
                <Switch
                  size="small"
                  checked={pageBreaksOf(content)[k]}
                  onChange={(e) => onContent({ pageBreaks: { ...(content?.pageBreaks || {}), [k]: e.target.checked } })}
                />
              }
              label={
                <Typography variant="body2">
                  {label}{" "}
                  <Typography component="span" variant="caption" color="text.secondary">
                    - {help}
                  </Typography>
                </Typography>
              }
            />
          ))}
        </Stack>
      </SectionCard>

      <DragDropContext onDragEnd={onDragEnd}>
        {mode === "phase" && (
          <SectionCard title="Photos (Appendix A)" summary={summaryOf(null)} {...sectionCard("sec:*")}>
            {zones(null)}
          </SectionCard>
        )}
        {mode === "sample" && free.length > 0 && (
          <SectionCard
            title="Not given to a sample"
            subtitle="Printed first, without a sample heading. Drag them to a sample below."
            summary={summaryOf("")}
            {...sectionCard("sec:")}
          >
            {zones("")}
          </SectionCard>
        )}
        {mode === "sample" && samples.length === 0 && <Alert severity="info">Add a sample or batch above, then its photos.</Alert>}
        {mode === "sample" &&
          samples.map((s, i) => (
            <SectionCard
              key={s}
              summary={summaryOf(s)}
              {...sectionCard(`sec:${s}`)}
              title={
                <SaveField
                  label={
                    batchOfGroup(s) != null
                      ? "Batch heading (prints under TEST SETUP PHOTOS)"
                      : perTest
                        ? "Test stage (prints with PHOTOS after it)"
                        : "Sample / batch heading"
                  }
                  value={groupTitle(content, s)}
                  onSave={(v) => renameSample(s, v)}
                  sx={{ maxWidth: 420, "& input": { fontWeight: 600 } }}
                />
              }
              action={
                <>
                  <IconButton size="small" disabled={i === 0} onClick={() => moveSample(i, -1)} title="Move up">
                    <ArrowUpwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" disabled={i === samples.length - 1} onClick={() => moveSample(i, 1)} title="Move down">
                    <ArrowDownwardIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    color="error"
                    disabled={batchOfGroup(s) != null}
                    onClick={() => removeSample(s)}
                    title={batchOfGroup(s) != null ? "A batch of Table 03: remove its row there" : "Remove"}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </>
              }
            >
              {zones(s)}
            </SectionCard>
          ))}
      </DragDropContext>
    </Box>
  );
}
