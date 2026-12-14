import { useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Box,
  Typography,
  Stepper,
  Step,
  StepButton,
  IconButton,
  Radio,
  RadioGroup,
  FormControlLabel,
  FormControl,
  FormLabel,
  TextField,
  Grid,
  Alert,
  Chip,
  Stack,
  Switch,
  Autocomplete,
  InputAdornment,
  Checkbox,
  Tooltip,
} from "@mui/material";
import { Close as CloseIcon } from "@mui/icons-material";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import { toast } from "react-toastify";
import dayjs from "dayjs";
import advancedFormat from "dayjs/plugin/advancedFormat";

import { serverBaseAddress } from "../../Pages/APIPage";
import ImageUploadSection from "./ImageUploadSection";
import ChambersPicker, { toChamber, forReport, startingChambers } from "./ChambersPicker";
import ReportContentStep from "./ReportContentStep";
import LivePreview from "./LivePreview";
import SectionCard from "./SectionCard";
import PhotoManager from "../../JC/ReportWorkflow/PhotoManager";
import GraphManager from "../../JC/ReportWorkflow/GraphManager";
import DataTablesEditor from "./DataTablesEditor";
import HelpOutlineIcon from "@mui/icons-material/HelpOutline";
import { HelpSections } from "../help/HelpButton";
import { REPORT_HELP } from "../help/reportHelp";
import { PHASES, listPhotos } from "../../JC/ReportWorkflow/reportPhotos";
import { customTablesOf, defaultContent, eutRowsOf, photoModeOf, withFamily } from "../../Reports/reportLayouts";
import { DEFAULT_PRESSURE } from "../../Reports/GeneralInfoTable";

dayjs.extend(advancedFormat);

const SAVE_AFTER_MS = 2500; // saved this long after the last change

// The builder | live preview split: the builder's share of the width (%), changed by dragging
// the bar between them (double-click: back to the usual), kept for next time
const SPLIT_KEY = "lb-report-builder-split";
const SPLIT_DEFAULT = 55;
const SPLIT_MIN = 25;
const SPLIT_MAX = 80;
const savedSplit = () => {
  const v = Number(localStorage.getItem(SPLIT_KEY));
  return v >= SPLIT_MIN && v <= SPLIT_MAX ? v : SPLIT_DEFAULT;
};

function useSplit() {
  const [split, setSplit] = useState(savedSplit);
  const [dragging, setDragging] = useState(false);
  const box = useRef(null);
  const latest = useRef(split);
  latest.current = split;
  const keep = (v) => {
    try {
      localStorage.setItem(SPLIT_KEY, String(Math.round(v)));
    } catch {
      // kept for this visit only
    }
  };
  const start = (e) => {
    e.preventDefault();
    setDragging(true);
    const move = (ev) => {
      const r = box.current?.getBoundingClientRect();
      if (!r?.width) return;
      const x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
      setSplit(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, (x / r.width) * 100)));
    };
    const stop = () => {
      setDragging(false);
      keep(latest.current);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", stop);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", stop);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", stop);
    window.addEventListener("touchmove", move);
    window.addEventListener("touchend", stop);
  };
  const reset = () => {
    setSplit(SPLIT_DEFAULT);
    keep(SPLIT_DEFAULT);
  };
  return { split, dragging, box, start, reset };
}

// A logo as a JPG data URL, at most 1200 x 800 px (white behind transparent parts)
const readLogo = (file) =>
  new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png)$/.test(file.type)) return reject(new Error("Pick a JPG or PNG image"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 1200 / img.width, 800 / img.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * k);
      canvas.height = Math.round(img.height * k);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image can't be read"));
    };
    img.src = url;
  });

// What was filled in, and what the job card is still missing for this report
const PrefillNotes = ({ prefill, restored, onStartOver }) => {
  const last = prefill.last;
  const sug = prefill.suggested || {};
  const expired = (sug.chambers || []).filter((c) => c.calibrationExpired);
  return (
    <Box sx={{ mb: 2, display: "grid", gap: 1 }}>
      {restored ? (
        <Alert
          severity="success"
          action={
            <Button size="small" color="inherit" onClick={onStartOver}>
              Start over
            </Button>
          }
        >
          Your saved work was restored (saved {dayjs(restored.updatedAt).format("DD-MM-YYYY hh:mm A")}
          {restored.updatedBy ? ` by ${restored.updatedBy}` : ""}).
        </Alert>
      ) : (
        <Alert severity="info" variant="outlined">
          {last
            ? `Filled in from the last issue of this report (v${last.version}, ${last.generatedBy || ""}${
                last.generatedAt ? `, ${dayjs(last.generatedAt).format("DD-MM-YYYY")}` : ""
              }). Generating again records version ${last.version + 1}.`
            : `Filled in from the job card${sug.reportTypeFrom ? `: report type from ${sug.reportTypeFrom}` : ""}${
                sug.companyLogo ? ", customer logo from Customers" : ""
              }${(sug.chambers || []).some((c) => c.chamberId) ? ", chamber details from Chamber Calibration" : ""}${
                sug.testCode ? `, test code ${sug.testCode} from the test category` : ""
              }.`}
        </Alert>
      )}
      {prefill.missing?.length > 0 && (
        <Alert severity="warning">
          Still missing for this report (fill them in the job card or Chamber Calibration):
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {prefill.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </Box>
        </Alert>
      )}
      {expired.length > 0 && (
        <Alert severity="error">
          Calibration was due before the test for {expired.map((c) => `${c.chamberId || c.name} (due ${c.calibrationDue})`).join(", ")}.
        </Alert>
      )}
    </Box>
  );
};

const Field = ({ label, children }) => (
  <Box sx={{ flex: "1 1 200px" }}>
    <Typography variant="body2" color="text.secondary">
      {label}
    </Typography>
    <Typography component="div" variant="body1" sx={{ mt: 0.5 }}>
      {children || <em style={{ color: "#999" }}>Not specified</em>}
    </Typography>
  </Box>
);

/**
 * The report builder: report info, content, photos, logo & graphs, review, with a live preview.
 * The work is saved on the server while it is typed (photos and graphs are kept as they are
 * uploaded), so a report can be left and picked up later, by anyone working on it.
 *
 * @param {boolean} open
 * @param {function} onClose
 * @param {function} onConfirm - gets the report config
 * @param {string} defaultReportType
 * @param {object} initialConfig - the config to go back to (Previous button of the draft's preview)
 * @param {object} prefill - /api/ts1/report-context: saved work, last issue, suggestions
 */
const ReportConfigDialogV2 = ({
  open,
  onClose,
  onConfirm,
  defaultReportType = "NABL",
  initialConfig = null,
  testCategory = "",
  prefill = null,
  reportTests = [], // the tests in this report (prepareReportData), for Table 03
  eutRows = [], // the report's EUTs (Table 02)
  allEutRows = [], // every EUT of the job card (to pick from in Table 02)
  eutMatch = "serial", // "all": the test's EUT serial no. matched none, so these are all the job card's EUTs
  testDetailId = null, // the report's (first) test row: its work, photos and graphs are kept under it
  onPreview = null, // (config) => Promise<Blob>: the draft for the live preview
  reportData = null, // the job card data of the report (for the test data tables in Graphs)
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const [testCode, setTestCode] = useState("");
  const [reportType, setReportType] = useState(defaultReportType);
  const [testReportNumber, setTestReportNumber] = useState("");
  const [ulrNumber, setUlrNumber] = useState("");
  const [originalReportIssueDate, setOriginalReportIssueDate] = useState(() => dayjs());
  const [chambers, setChambers] = useState([]); // see ChambersPicker
  const [content, setContent] = useState(null); // see ReportContentStep
  // source: "customer" (from the customer's details) or "upload" (picked here)
  const [logo, setLogo] = useState({ on: true, source: null, data: null });
  const [dragActive, setDragActive] = useState(false);
  const [photosVersion, setPhotosVersion] = useState(0); // a change of photos or graphs makes the preview again
  const [fileCounts, setFileCounts] = useState(null);
  const [restored, setRestored] = useState(null); // the saved work this session started from
  // "Generate the draft" updates the current draft version unless this is ticked
  const [newVersion, setNewVersion] = useState(false);
  const draftInfo = prefill?.draft || null;
  const [helpOpen, setHelpOpen] = useState(false);
  const splitter = useSplit();

  // An amendment (started in the report's panel): its number (149-A1/...), and the ULR, type and
  // original issue date of the report it amends - fixed here
  const amendment = prefill?.amendment || null;
  const applyAmendment = () => {
    if (!amendment) return;
    setTestReportNumber(amendment.reportNumber || "");
    setUlrNumber(amendment.ulrNumber || "");
    if (amendment.reportType) setReportType(amendment.reportType);
    if (amendment.originalIssueDate) setOriginalReportIssueDate(dayjs(amendment.originalIssueDate));
  };

  // ---- starting point ----
  const startFresh = (useLast) => {
    const last = useLast ? prefill?.last : null;
    const sug = prefill?.suggested || {};
    setReportType(last?.reportType || sug.reportType || defaultReportType);
    setTestCode(last?.testCode || sug.testCode || "");
    setTestReportNumber(last?.reportNumber || sug.reportNumber || "");
    setUlrNumber(last?.ulrNumber || "");
    setOriginalReportIssueDate(last?.issueDate ? dayjs(last.issueDate) : dayjs());
    setChambers(startingChambers(sug.chambers || [], last?.chambers || []));
    const lastContent = last?.content;
    const start = lastContent?.rows?.length ? withFamily(lastContent, lastContent.family) : defaultContent(reportTests, testCategory, eutRows);
    setContent({ ...start, euts: start.euts?.length ? start.euts : eutRowsOf(eutRows) });
    setLogo(sug.companyLogo ? { on: true, source: "customer", data: sug.companyLogo } : { on: true, source: null, data: null });
    setRestored(null);
    setActiveStep(0);
    applyAmendment();
  };

  const saveStatus = useRef({ baseline: null, snapshot: "" });
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState({ status: "idle" });

  useEffect(() => {
    if (!open) {
      setReady(false);
      return;
    }
    saveStatus.current.baseline = null;
    setSaveState({ status: "idle" });
    setNewVersion(false);
    if (initialConfig) {
      // back from the draft's preview
      setReportType(initialConfig.reportType || defaultReportType);
      setTestCode(initialConfig.testCode || "");
      setTestReportNumber(initialConfig.testReportNumber || "");
      setUlrNumber(initialConfig.ulrNumber || "");
      setOriginalReportIssueDate(initialConfig.originalReportIssueDateISO ? dayjs(initialConfig.originalReportIssueDateISO) : null);
      setChambers((initialConfig.chambers || []).map(toChamber));
      setContent(initialConfig.content || null);
      if (initialConfig.logoState) setLogo(initialConfig.logoState);
    } else if (prefill?.saved?.data) {
      // saved work
      const d = prefill.saved.data;
      const customerLogo = prefill.suggested?.companyLogo || null;
      setReportType(d.reportType || defaultReportType);
      setTestCode(d.testCode || "");
      setTestReportNumber(d.testReportNumber || "");
      setUlrNumber(d.ulrNumber || "");
      setOriginalReportIssueDate(d.issueDate ? dayjs(d.issueDate) : null);
      setChambers((d.chambers || []).map(toChamber));
      const saved = d.content || defaultContent(reportTests, testCategory, eutRows);
      // a draft saved without EUT rows gets the job card's
      setContent(saved.euts?.length ? saved : { ...saved, euts: eutRowsOf(eutRows) });
      setLogo(
        d.logo?.source === "upload" && d.logo.data
          ? d.logo
          : { on: d.logo?.on !== false, source: customerLogo ? "customer" : null, data: customerLogo }
      );
      setActiveStep(d.activeStep || 0);
      setRestored(prefill.saved);
    } else {
      startFresh(true);
    }
    applyAmendment();
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialConfig, prefill]);

  // ---- saving while working ----
  const snapshot = JSON.stringify({
    reportType,
    testCode,
    testReportNumber,
    ulrNumber,
    issueDate: originalReportIssueDate ? originalReportIssueDate.format("YYYY-MM-DD") : null,
    chambers,
    content,
    // a logo from the customer's details is read from there next time
    logo: { on: logo.on, source: logo.source, data: logo.source === "upload" ? logo.data : null },
    activeStep,
  });
  saveStatus.current.snapshot = snapshot;

  const saveNow = async () => {
    if (!testDetailId || !ready) return false;
    const body = saveStatus.current.snapshot;
    saveStatus.current.baseline = body;
    setSaveState({ status: "saving" });
    try {
      const r = await axios.put(`${serverBaseAddress}/api/ts1/reports/${testDetailId}/builder-draft`, { data: JSON.parse(body) });
      setSaveState({ status: "saved", at: r.data?.updatedAt });
      return true;
    } catch (err) {
      saveStatus.current.baseline = null; // the next change tries again
      setSaveState({ status: "error", text: err?.response?.data?.error || "Could not save" });
      return false;
    }
  };

  useEffect(() => {
    if (!ready || !testDetailId) return undefined;
    if (saveStatus.current.baseline === null) {
      if (saveState.status !== "error") saveStatus.current.baseline = snapshot;
      if (saveState.status !== "error") return undefined;
    }
    if (snapshot === saveStatus.current.baseline) return undefined;
    setSaveState({ status: "unsaved" });
    const t = setTimeout(saveNow, SAVE_AFTER_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, ready, testDetailId]);

  const hasUnsaved = () =>
    ready && testDetailId && (saveState.status === "error" || (saveStatus.current.baseline !== null && saveStatus.current.snapshot !== saveStatus.current.baseline));

  const saveProgress = async () => {
    if (await saveNow()) toast.success("Saved. You can close this and continue later.", { autoClose: 3000 });
    else toast.error("Could not save. Please try again.");
  };

  const startOver = async () => {
    if (!window.confirm("Forget what was typed for this report and start again from the job card? Photos and graphs stay.")) return;
    try {
      if (testDetailId) await axios.delete(`${serverBaseAddress}/api/ts1/reports/${testDetailId}/builder-draft`);
      saveStatus.current.baseline = null;
      startFresh(false);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Could not start over");
    }
  };

  // ---- the config for the report ----
  const buildConfig = () => ({
    reportType,
    testCode,
    testReportNumber,
    ulrNumber,
    originalReportIssueDate: originalReportIssueDate ? originalReportIssueDate.format("Do MMM YYYY") : "",
    originalReportIssueDateISO: originalReportIssueDate ? originalReportIssueDate.format("YYYY-MM-DD") : null,
    chambers: forReport(chambers), // name + details for each chamber
    content: content || defaultContent(reportTests, testCategory, eutRows),
    companyLogoBase64: logo.on ? logo.data : null,
    logoState: logo,
    docControl: prefill?.docControl || null,
    signers: prefill?.signers || null, // draft names / designations (Signatories)
    newVersion: !draftInfo?.updatable || newVersion,
    amendment, // page 1: the original issue date and the table of amendments under the signatures
  });

  const previewVersion = JSON.stringify([
    reportType,
    testCode,
    testReportNumber,
    ulrNumber,
    originalReportIssueDate ? originalReportIssueDate.format("YYYY-MM-DD") : "",
    chambers,
    content,
    logo.on,
    logo.data ? logo.data.length : 0,
    photosVersion,
  ]);

  // Every draft needs its report number. The ULR number is optional on a draft: the final NABL
  // report must have it (asked for when the final is made, if not given here).
  const [showMissing, setShowMissing] = useState(false);
  const missingReportNo = !String(testReportNumber || "").trim();

  const handleConfirm = () => {
    if (hasUnsaved()) saveNow();
    if (missingReportNo) {
      setShowMissing(true);
      setActiveStep(0);
      toast.error("The draft can't be made without the Report Number. Fill it in on Report info, then generate the draft.", { autoClose: 8000 });
      return;
    }
    onConfirm(buildConfig());
  };

  const handleClose = () => {
    if (hasUnsaved()) saveNow();
    onClose();
  };

  const pickLogo = async (files) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const data = await readLogo(file);
      setLogo({ on: true, source: "upload", data });
    } catch (err) {
      toast.error(err.message);
    }
  };
  const customerLogo = prefill?.suggested?.companyLogo || null;

  // photo and graph counts for the review
  useEffect(() => {
    if (activeStep !== 4 || !testDetailId) return;
    listPhotos(testDetailId)
      .then((list) => setFileCounts(list))
      .catch(() => setFileCounts(null));
  }, [activeStep, testDetailId, photosVersion]);

  // lab temperature, humidity and pressure, kept with the report's content
  const labConditions = content?.lab || {};
  const setLab = (key, value) => setContent((c) => (c ? { ...c, lab: { ...(c.lab || {}), [key]: value } } : c));

  const steps = ["Report Info", "Report Content", "Photos", "Logo & Graphs", "Review"];

  const renderStepContent = (step) => {
    switch (step) {
      case 0:
        return (
          <Box>
            {prefill && <PrefillNotes prefill={prefill} restored={restored} onStartOver={startOver} />}
            <SectionCard title="Report details">
              {amendment && (
                <Alert severity="info" sx={{ mb: 1.5 }}>
                  <b>Amendment A{amendment.no}</b> of report {amendment.originalNumber}: report number {amendment.reportNumber}
                  {amendment.ulrNumber ? `, the same ULR ${amendment.ulrNumber}` : ""}. Page 1 shows the original issue date and, under the
                  signatures, the table of amendments. The reason and page numbers are changed in the report's panel.
                </Alert>
              )}
              <FormControl component="fieldset" disabled={!!amendment}>
                <FormLabel component="legend">Report Type *</FormLabel>
                <RadioGroup row value={reportType} onChange={(e) => setReportType(e.target.value)}>
                  <FormControlLabel value="NABL" control={<Radio />} label="NABL Report" />
                  <FormControlLabel value="NON-NABL" control={<Radio />} label="NON-NABL Report" />
                </RadioGroup>
              </FormControl>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6} md={4}>
                  <Autocomplete
                    freeSolo
                    options={prefill?.testCodeOptions || []}
                    groupBy={(o) => o.group}
                    getOptionLabel={(o) => (typeof o === "string" ? o : o.code)}
                    renderOption={(props, o) => (
                      <li {...props} key={`${o.group}-${o.code}-${o.label}`}>
                        <Box sx={{ display: "flex", gap: 1, width: "100%" }}>
                          <b>{o.code}</b>
                          <Typography variant="body2" color="text.secondary" noWrap>
                            {o.label}
                          </Typography>
                        </Box>
                      </li>
                    )}
                    filterOptions={(options, { inputValue }) => {
                      const q = inputValue.toLowerCase();
                      return options.filter((o) => o.code.toLowerCase().includes(q) || o.label.toLowerCase().includes(q));
                    }}
                    inputValue={testCode}
                    onInputChange={(e, value) => setTestCode((value || "").toUpperCase())}
                    onChange={(e, value) => setTestCode(((typeof value === "string" ? value : value?.code) || "").toUpperCase())}
                    renderInput={(params) => (
                      <TextField {...params} label="Test Code" margin="normal" placeholder="Pick a category or type, e.g. TC, VIB/TC/VIB" helperText="Pick from the list or type your own" />
                    )}
                  />
                </Grid>
                <Grid item xs={12} sm={6} md={4}>
                  <TextField
                    label="Report Number"
                    required
                    variant="outlined"
                    fullWidth
                    margin="normal"
                    value={testReportNumber}
                    onChange={(e) => setTestReportNumber(e.target.value)}
                    disabled={!!amendment}
                    error={showMissing && missingReportNo}
                    helperText={amendment ? "The amendment's number" : showMissing && missingReportNo ? "Needed for every draft" : ""}
                  />
                </Grid>
                {reportType === "NABL" && (
                  <Grid item xs={12} sm={6} md={4}>
                    <TextField
                      label="ULR Number"
                      variant="outlined"
                      fullWidth
                      margin="normal"
                      value={ulrNumber}
                      onChange={(e) => setUlrNumber(e.target.value)}
                      disabled={!!amendment}
                      helperText={amendment ? "An amendment keeps the ULR of the report it amends" : "Optional on a draft - needed for the final NABL report"}
                    />
                  </Grid>
                )}
                <Grid item xs={12} sm={6} md={4}>
                  <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <DatePicker
                      label="Original Report Issue Date"
                      value={originalReportIssueDate}
                      onChange={(v) => setOriginalReportIssueDate(v)}
                      format="DD-MM-YYYY"
                      disabled={!!amendment}
                      slotProps={{ textField: { fullWidth: true, margin: "normal" } }}
                    />
                  </LocalizationProvider>
                </Grid>
              </Grid>
              <Typography variant="subtitle2" sx={{ mt: 2 }}>
                Lab environmental conditions (Table 01)
              </Typography>
              <Grid container spacing={2}>
                {[
                  ["temperature", "Temperature", "°C", "e.g. 24.5"],
                  ["humidity", "Humidity", "%RH", "e.g. 55"],
                  ["pressure", "Atmospheric pressure", "kPa", ""],
                ].map(([key, label, unit, placeholder]) => (
                  <Grid item xs={12} sm={4} key={key}>
                    <TextField
                      label={label}
                      fullWidth
                      margin="normal"
                      placeholder={placeholder}
                      value={key === "pressure" ? labConditions.pressure ?? DEFAULT_PRESSURE : labConditions[key] || ""}
                      onChange={(e) => setLab(key, e.target.value)}
                      InputProps={{ endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }}
                      helperText={
                        key === "pressure"
                          ? labConditions.pressure !== undefined && labConditions.pressure !== DEFAULT_PRESSURE
                            ? `Usually ${DEFAULT_PRESSURE} kPa`
                            : "Change only if needed"
                          : "Left empty: printed as ____ to fill in by hand"
                      }
                    />
                  </Grid>
                ))}
              </Grid>
            </SectionCard>
            <SectionCard title="Chambers used">
              <ChambersPicker chambers={chambers} setChambers={setChambers} options={prefill?.chamberOptions || []} fromRow={prefill?.suggested?.chambers || []} />
            </SectionCard>
          </Box>
        );

      case 1:
        return <ReportContentStep value={content} onChange={setContent} eutRows={eutRows} allEutRows={allEutRows} eutMatch={eutMatch} />;

      case 2:
        return (
          <PhotoManager
            testDetailId={testDetailId}
            content={content}
            onContent={(patch) => setContent((c) => ({ ...c, ...patch }))}
            onChanged={() => setPhotosVersion((v) => v + 1)}
          />
        );

      case 3:
        return (
          <Box>
            <SectionCard
              title="Customer logo"
              action={<FormControlLabel control={<Switch checked={logo.on} onChange={(e) => setLogo({ ...logo, on: e.target.checked })} />} label="On the first page" />}
            >
              {logo.on && (
                <>
                  {logo.source === "customer" && (
                    <Alert severity="success" sx={{ mb: 1.5 }}>
                      From the customer's details (Customers page). Upload another one below only for this report.
                    </Alert>
                  )}
                  {!logo.data && (
                    <Alert severity="info" sx={{ mb: 1.5 }}>
                      No logo is saved for this customer. Save it on the Customers page for all their reports, or upload one here for this report.
                    </Alert>
                  )}
                  <ImageUploadSection
                    title="Company Logo"
                    type="companyLogo"
                    images={logo.data ? [{ name: logo.source === "customer" ? "Customer logo" : "Uploaded logo" }] : []}
                    previews={logo.data ? [{ preview: logo.data }] : []}
                    onUpload={pickLogo}
                    onRemove={() => setLogo({ ...logo, source: null, data: null })}
                    dragActive={dragActive}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      pickLogo(e.dataTransfer.files);
                    }}
                    multiple={false}
                  />
                  {logo.source === "upload" && customerLogo && (
                    <Button size="small" sx={{ mt: 1 }} onClick={() => setLogo({ on: true, source: "customer", data: customerLogo })}>
                      Use the logo from the customer's details
                    </Button>
                  )}
                </>
              )}
            </SectionCard>
            <SectionCard title="Graphs and test documents">
              <GraphManager testDetailId={testDetailId} content={content} onChanged={() => setPhotosVersion((v) => v + 1)} />
            </SectionCard>
            <DataTablesEditor reportData={reportData} content={content} onContent={(patch) => setContent((c) => ({ ...c, ...patch }))} />
          </Box>
        );

      case 4: {
        const photos = (fileCounts || []).filter((p) => p.phase !== "graph");
        const graphs = (fileCounts || []).filter((p) => p.phase === "graph");
        return (
          <Box>
            <Alert severity="info" sx={{ mb: 2 }}>
              This makes the draft (marked DRAFT). The final is made later from the report's Word version, on the report's page: signatures, NABL mark and the final issue date are added there.
            </Alert>
            <SectionCard title="Report details">
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
                <Field label="Report Type">
                  <Chip label={reportType} color={reportType === "NABL" ? "primary" : "secondary"} size="small" />
                </Field>
                <Field label="Test Code">{testCode}</Field>
                <Field label="Test Report Number">{testReportNumber}</Field>
                {reportType === "NABL" && <Field label="ULR Number">{ulrNumber}</Field>}
                <Field label="Report Issue Date">{originalReportIssueDate ? originalReportIssueDate.format("DD-MM-YYYY") : ""}</Field>
                <Field label="Lab conditions">
                  {[
                    labConditions.temperature && `${labConditions.temperature} °C`,
                    labConditions.humidity && `${labConditions.humidity} %RH`,
                    `${labConditions.pressure ?? DEFAULT_PRESSURE} kPa`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Field>
              </Box>
            </SectionCard>
            <SectionCard title={`Chambers (${chambers.length})`}>
              <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
                {chambers.map((c, i) => (
                  <Box key={c.key || i} sx={{ flex: "1 1 240px" }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {c.name || <em style={{ color: "#999" }}>No name</em>}
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: "pre-line" }}>
                      {c.details}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </SectionCard>
            <SectionCard title="Tables">
              <Typography variant="body2">
                Table 02: {(content?.euts || []).length} row(s) · Table 03: {(content?.rows || []).length} row(s)
                {(() => {
                  const own = customTablesOf(content).filter((t) => String(t?.rows || "").trim()).length;
                  return own ? ` · own tables: ${own}` : "";
                })()}
              </Typography>
            </SectionCard>
            <SectionCard title="Photos, graphs and logo">
              <Typography variant="body2">
                {photoModeOf(content) === "sample" ? "Sample wise" : "All together"}:{" "}
                {PHASES.filter(([k]) => photos.some((p) => p.phase === k))
                  .map(([k, t]) => `${t} ${photos.filter((p) => p.phase === k).length}`)
                  .join(" · ") || "no photos"}
              </Typography>
              <Typography variant="body2">
                Graphs and documents: {graphs.length}
                {graphs.length ? ` (${graphs.filter((g) => g.layout === "landscape").length} landscape)` : ""}
              </Typography>
              <Typography variant="body2">Customer logo: {logo.on && logo.data ? "included" : "not included"}</Typography>
            </SectionCard>
          </Box>
        );
      }

      default:
        return null;
    }
  };

  const savedText =
    saveState.status === "saving"
      ? "Saving..."
      : saveState.status === "saved"
        ? `Saved ${saveState.at ? dayjs(saveState.at).format("hh:mm A") : ""}`
        : saveState.status === "unsaved"
          ? "Unsaved changes"
          : saveState.status === "error"
            ? saveState.text
            : restored
              ? `Saved ${dayjs(restored.updatedAt).format("DD-MM hh:mm A")}`
              : "";

  return (
    <Dialog open={open} onClose={handleClose} fullScreen>
      <DialogTitle sx={{ py: 1.25 }}>
        <Box display="flex" alignItems="center" justifyContent="space-between">
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h6">Report builder</Typography>
            {testDetailId && savedText && (
              <Chip size="small" variant="outlined" color={saveState.status === "error" ? "error" : saveState.status === "saved" ? "success" : "default"} label={savedText} />
            )}
          </Stack>
          <Box>
            <Button startIcon={<HelpOutlineIcon />} onClick={() => setHelpOpen(true)} sx={{ mr: 1 }}>
              How it works
            </Button>
            {testDetailId && (
              <Button onClick={saveProgress} sx={{ mr: 1 }} disabled={saveState.status === "saving"}>
                Save progress
              </Button>
            )}
            {draftInfo?.updatable ? (
              <Tooltip
                title={
                  newVersion
                    ? `Makes draft version ${draftInfo.version + 1}; version ${draftInfo.version} stays as it is`
                    : `Generating updates draft version ${draftInfo.version} (no new version). Tick to keep it and make version ${draftInfo.version + 1}.`
                }
              >
                <FormControlLabel
                  sx={{ mr: 1.5 }}
                  control={<Checkbox size="small" checked={newVersion} onChange={(e) => setNewVersion(e.target.checked)} />}
                  label={<Typography variant="body2">Save as a new version</Typography>}
                />
              </Tooltip>
            ) : (
              draftInfo && (
                <Tooltip title={`Draft version ${draftInfo.version} went to the customer or was uploaded by hand, so it is kept as it is`}>
                  <Chip size="small" sx={{ mr: 1.5 }} label={`Makes draft version ${draftInfo.version + 1}`} />
                </Tooltip>
              )
            )}
            <Button onClick={handleConfirm} variant="contained" sx={{ mr: 1 }}>
              {draftInfo?.updatable && !newVersion ? `Update draft v${draftInfo.version}` : "Generate the draft"}
            </Button>
            <IconButton onClick={handleClose} size="small" title="Save and close">
              <CloseIcon />
            </IconButton>
          </Box>
        </Box>
      </DialogTitle>

      <Stepper activeStep={activeStep} alternativeLabel nonLinear sx={{ px: 3, pt: 2, mb: 2 }}>
        {steps.map((label, index) => (
          <Step key={label}>
            <StepButton onClick={() => setActiveStep(index)}>{label}</StepButton>
          </Step>
        ))}
      </Stepper>

      <DialogContent
        dividers
        ref={splitter.box}
        sx={{ p: 0, display: "flex", minHeight: 0, bgcolor: "#f6f8fa", ...(splitter.dragging ? { userSelect: "none", cursor: "col-resize" } : {}) }}
      >
        <Box sx={{ flex: onPreview ? { xs: 1, md: `0 0 ${splitter.split}%` } : 1, overflowY: "auto", p: 2, minWidth: 0 }}>{renderStepContent(activeStep)}</Box>
        {onPreview && (
          <>
            {/* drag sideways to make the preview wider or narrower */}
            <Box
                title="Drag sideways to resize the preview (double-click: back to the usual size)"
                onMouseDown={splitter.start}
                onTouchStart={splitter.start}
                onDoubleClick={splitter.reset}
                sx={{
                  flex: "0 0 8px",
                  display: { xs: "none", md: "flex" },
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "col-resize",
                  bgcolor: splitter.dragging ? "primary.light" : "#e3e8ee",
                  "&:hover": { bgcolor: "primary.light" },
                  "&::after": { content: '""', width: 2, height: 32, borderRadius: 1, bgcolor: "rgba(0,0,0,0.35)" },
                }}
              />
            <Box
              sx={{
                flex: 1,
                minWidth: 0,
                display: { xs: "none", md: "flex" },
                flexDirection: "column",
                bgcolor: "#fff",
                // the drag isn't caught by the preview's own content
                ...(splitter.dragging ? { pointerEvents: "none" } : {}),
              }}
            >
              {open && <LivePreview config={buildConfig()} version={previewVersion} onPreview={onPreview} large={(fileCounts || []).length > 40} />}
            </Box>
          </>
        )}
      </DialogContent>

      <DialogActions sx={{ p: 2, justifyContent: "space-between" }}>
        <Button onClick={handleClose} variant="outlined">
          {testDetailId ? "Save and close" : "Close"}
        </Button>
        <Box>
          <Button disabled={activeStep === 0} onClick={() => setActiveStep((s) => s - 1)} sx={{ mr: 1 }}>
            Back
          </Button>
          {activeStep === steps.length - 1 ? (
            <Button onClick={handleConfirm} variant="contained">
              {draftInfo?.updatable && !newVersion ? `Update draft v${draftInfo.version}` : "Generate the draft"}
            </Button>
          ) : (
            <Button onClick={() => setActiveStep((s) => s + 1)} variant="contained">
              Next
            </Button>
          )}
        </Box>
      </DialogActions>
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} maxWidth="md" fullWidth scroll="paper">
        <DialogTitle>
          <Box display="flex" alignItems="center">
            <Typography variant="h6" sx={{ flex: 1 }}>
              {REPORT_HELP.title} - how it works
            </Typography>
            <IconButton size="small" onClick={() => setHelpOpen(false)}>
              <CloseIcon />
            </IconButton>
          </Box>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {REPORT_HELP.summary}
          </Typography>
          <HelpSections help={REPORT_HELP} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setHelpOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
};

export default ReportConfigDialogV2;
