import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  TableContainer,
  Paper,
  Table,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
  Typography,
  Dialog,
  DialogTitle,
  IconButton,
  Button,
  Grid,
  Box,
  Tooltip,
  Checkbox,
  CircularProgress,
  Chip,
  Stack,
  Avatar,
  DialogContent,
  DialogActions,
  TextField,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SouthEastIcon from "@mui/icons-material/SouthEast";
import NorthEastIcon from "@mui/icons-material/NorthEast";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import AssignmentIcon from "@mui/icons-material/Assignment";
import VisibilityIcon from "@mui/icons-material/Visibility";
import DownloadIcon from "@mui/icons-material/Download";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import BusinessIcon from "@mui/icons-material/Business";
import DescriptionIcon from "@mui/icons-material/Description";
import ScienceIcon from "@mui/icons-material/Science";
import NotesIcon from "@mui/icons-material/Notes";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import EditIcon from "@mui/icons-material/Edit";
import HistoryIcon from "@mui/icons-material/History";
import PersonIcon from "@mui/icons-material/Person";
import EventIcon from "@mui/icons-material/Event";
import dayjs from "dayjs";
import axios from "axios";

import Slide from "@mui/material/Slide";
import { serverBaseAddress } from "../Pages/APIPage";
import { UserContext } from "../Pages/UserContext";
// import { useNavigate } from "react-router-dom";
import JobCardComponent from "./JobCardComponent";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import AuditHistoryDialog from "../components/AuditHistoryDialog";
import ReportConfigDialogV2 from "../components/ReportConfig/ReportConfigDialogV2";
import { GenerateReportDocument } from "../Reports/MainReportDocument";
import { prepareReportData } from "./TS1ReportDocument";
import { toast } from "react-toastify";
import JCChecklistPanel from "./ReportWorkflow/JCChecklistPanel";
import ReportStageButton from "./ReportWorkflow/ReportStageButton";
import FinalReleaseBox from "./ReportWorkflow/FinalReleaseBox";
import { loadReportPhotos } from "./ReportWorkflow/reportPhotos";
import {
  errorText,
  loadJcWorkflow,
  loadReportAssets,
  reportForRow,
  uploadReportFile,
} from "./ReportWorkflow/reportWorkflow";
import { canEditClosedJobcard } from "./jcPermissions";

const Transition = forwardRef(function Transition(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

// Function to format datetime
const formatDateTime = (dateString) => {
  const dateValue = dayjs(dateString);
  if (!dateValue.isValid()) {
    return "";
  }

  return dateValue.format("DD/MM/YYYY HH:mm");
};

// Look of the preview window
const BRAND = "#003366";
const STATUS_COLOR = { Open: "warning", Running: "info", "Test Completed": "secondary", Closed: "success", Close: "success" };
// The job card details in groups (labels as JCHome gives them)
const DETAIL_GROUPS = [
  { title: "Customer", icon: <BusinessIcon fontSize="small" />, labels: ["Company Name", "Company Address", "Customer Name", "Customer Email", "Contact Number", "Project Name"] },
  {
    title: "Job card",
    icon: <DescriptionIcon fontSize="small" />,
    labels: ["SRF Number", "SRF Date", "PO Number", "DC Number", "JC Open Date", "Item Received Date", "JC Created By", "JC Status", "JC Close Date"],
  },
  {
    title: "Testing",
    icon: <ScienceIcon fontSize="small" />,
    labels: ["Test Category", "Test Discipline", "Sample Condition", "Type of Request", "Report Type", "Test Witnessed By", "Test Instructions"],
  },
];
const sectionSx = { p: { xs: 1.5, sm: 2 }, mt: 2, borderRadius: 2, border: "1px solid", borderColor: "divider", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", overflowX: "auto" };
const sectionTitleSx = { fontWeight: 700, color: BRAND, fontSize: "1.05rem", mb: 1.5, display: "flex", alignItems: "center", gap: 1 };
const tableSx = {
  minWidth: "100%",
  "& tbody tr:nth-of-type(even)": { bgcolor: "rgba(0, 51, 102, 0.03)" },
  "& tbody tr:hover": { bgcolor: "rgba(0, 102, 153, 0.07)" },
  "& td": { borderColor: "rgba(0,0,0,0.06)" },
};
const isBlank = (v) => v === null || v === undefined || (typeof v === "string" && (!v.trim() || v.trim() === "undefined" || v.trim() === "null"));
const nasChip = (v) =>
  v ? <Chip size="small" variant="outlined" color={v === "Yes" ? "success" : v === "No" ? "error" : "default"} label={v} sx={{ height: 22 }} /> : "–";

function DetailCard({ title, icon, items, wide = false }) {
  if (!items.length) return null;
  return (
    <Grid item xs={12} md={wide ? 12 : 4}>
      <Paper sx={{ ...sectionSx, mt: 0, height: "100%" }}>
        <Typography sx={sectionTitleSx}>
          <Avatar sx={{ width: 28, height: 28, bgcolor: "rgba(0,51,102,0.08)", color: BRAND }}>{icon}</Avatar>
          {title}
        </Typography>
        <Stack spacing={1.25}>
          {items.map((d, i) => (
            <Box key={i}>
              <Typography variant="caption" color="text.secondary" sx={{ textTransform: "uppercase", letterSpacing: 0.4, fontWeight: 600 }}>
                {d.label}
              </Typography>
              <Typography component="div" variant="body2" sx={{ fontWeight: 500, wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
                {isBlank(d.value) ? <span style={{ color: "#9e9e9e" }}>–</span> : d.value}
              </Typography>
            </Box>
          ))}
        </Stack>
      </Paper>
    </Grid>
  );
}

export default function JCPreview({
  open,
  onClose,
  jcCategory,
  jcNumber,
  jcStatus,
  primaryJCDetails,
  eutRows,
  testRows,
  testDetailsRows,
  attachedFiles = [],
  onEdit,
  editJc,
  jcId,
  jobcard = null, // the saved bea_jobcards row (report data is taken from it)
  openReportFor = null, // from the Reports board: the test row whose report window opens at once
  onReportOpened,
}) {
  const { loggedInUserDepartment, loggedInUserRole, access } =
    useContext(UserContext);

  // State for attached-document preview
  const [attachmentPreviewOpen, setAttachmentPreviewOpen] = useState(false);
  const [attachmentBlob, setAttachmentBlob] = useState(null);
  const [attachmentName, setAttachmentName] = useState("");
  const [attachmentType, setAttachmentType] = useState("");
  const [attachmentLoading, setAttachmentLoading] = useState(false);

  // State for document preview modal
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewDocumentBlob, setPreviewDocumentBlob] = useState(null);
  const [previewFileName, setPreviewFileName] = useState("");

  // State for report config dialog
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [pendingReportData, setPendingReportData] = useState(null);
  const [lastReportConfig, setLastReportConfig] = useState(null); // Store last config for Previous button
  const [reportPrefill, setReportPrefill] = useState(null); // what the report dialog fills in itself

  // State for audit history dialog
  const [auditHistoryOpen, setAuditHistoryOpen] = useState(false);

  //State for ESS Tests selection and to generate ESS test report.
  const [selectedESSTests, setSelectedESSTests] = useState([]);

  // Report workflow and checklist of this job card (stages, reviews, final issues)
  const [workflow, setWorkflow] = useState(null);
  const refreshWorkflow = useCallback(() => {
    if (!open || !jcNumber || (jcCategory && jcCategory !== "TS1")) return;
    loadJcWorkflow(jcNumber)
      .then(setWorkflow)
      .catch(() => setWorkflow(null));
  }, [open, jcNumber, jcCategory]);
  useEffect(() => {
    refreshWorkflow();
  }, [refreshWorkflow]);

  // Tests done only for R&D: "No report" with an optional reason (saved at once)
  const [noReportFor, setNoReportFor] = useState(null); // the row being marked
  const [noReportReason, setNoReportReason] = useState("");
  const [noReportLocal, setNoReportLocal] = useState({}); // changes made in this window
  const noReportOf = (row) => {
    if (noReportLocal[row.id]) return noReportLocal[row.id];
    const saved = (workflow?.noReports || []).find((n) => n.testDetailId === row.id);
    return { noReport: !!saved, reason: saved?.reason || "" };
  };
  const saveNoReport = async (row, on, reason = "") => {
    try {
      await axios.put(`${serverBaseAddress}/api/ts1/tests/${row.id}/no-report`, { noReport: on, reason });
      setNoReportLocal((m) => ({ ...m, [row.id]: { noReport: on, reason: on ? reason.trim() : "" } }));
      setNoReportFor(null);
      refreshWorkflow();
      toast.success(on ? "Marked: no report needed (R&D)" : "The test needs a report again");
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const isTS1Testing = loggedInUserDepartment === "TS1 Testing";
  const isReportsAndScrutiny = loggedInUserDepartment === "Reports & Scrutiny";
  const isAdminOrAccounts =
    loggedInUserDepartment === "Administration" ||
    loggedInUserDepartment === "Accounts";
  const isLabManager = loggedInUserRole === "Lab Manager";
  const canEditJC =
    isLabManager || isAdminOrAccounts || isReportsAndScrutiny || isTS1Testing;
  // A closed job card: Administration, the Lab Manager, Accounts, Reports and Quality may edit it
  // (the server checks this too)
  const canEditClosed = canEditClosedJobcard({
    department: loggedInUserDepartment,
    role: loggedInUserRole,
    isAdmin: !!access?.isAdmin,
  });
  const isClosedJc = ["Closed", "Close"].includes(jcStatus);
  const disableEditButton = !canEditJC || (isClosedJc && !canEditClosed);

  const eutTableHeaderNames = [
    "Sl No",
    "Nomenclature/Eut Description",
    "Quantity",
    "Part Number",
    "Model Number",
    "Serial Number",
  ];

  const testsTableHeaderNames = [
    "Sl No",
    "Test Name",
    "Test Type",
    "Test Standard",
    "Test Profile",
  ];

  const testPerformedTableHeaderNames = [
    "Sl No",
    "Test Name",
    "Test Chamber",
    "EUT Serial Number",
    "Test Standard",
    "Test Started By",
    "Test Started Date & Time",
    "Test Ended Date & Time",
    "Test Duration",
    "Actual Test Duration",
    "Unit",
    "Test Ended By",
    "Remarks",
    "Test Photos on BEA NAS",
    "Test Graphs & Test End Photos on BEA NAS",
    "Test Reviewed By",

    // "Report Prepartion Status",
    "Test Report Delivery Instructions",
    "Report Number",
    "Report Prepared By",
    "NABL Uploaded",
    "Report Delivery Status",
    "Report",
  ];

  const tableHeaderStyle = {
    background: "linear-gradient(90deg, #003366 0%, #006699 100%)",
  };
  const tableCellStyle = { color: "white", fontWeight: 600, whiteSpace: "nowrap", borderBottom: 0 };

  // const navigate = useNavigate();

  const onEditJC = (item) => {
    onEdit(item);
  };

  // Job card fields for the report, from the saved row (dates stay dates, so the
  // report formats them itself)
  const jobcardFields = () => {
    const j = jobcard || {};
    return {
      jcNumber: jcNumber,
      jcCategory: jcCategory,
      srfNumber: j.srf_number || "",
      dcNumber: j.dcform_number || "",
      poNumber: j.po_number || "",
      jcOpenDate: j.jc_open_date || "",
      srfDate: j.srf_date || "",
      itemReceivedDate: j.item_received_date || "",
      jcCloseDate: j.jc_closed_date || "",
      jcStatus: j.jc_status || jcStatus || "",
      companyName: j.company_name || "",
      companyAddress: j.company_address || "",
      customerName: j.customer_name || "",
      customerEmail: j.customer_email || "",
      customerNumber: j.customer_number || "",
      projectName: j.project_name || "",
      testCategory: j.test_category || "",
      testDiscipline: j.test_discipline || "",
      typeOfRequest: j.type_of_request || "",
      jcCreatedBy: j.jc_created_by || "",
      testInstructions: j.test_instructions || "",
      sampleCondition: j.sample_condition || "",
      reportType: j.report_type || "",
      observations: j.observations || "",
    };
  };

  // Report number, NABL, chambers, logo... filled in from the job card / last issue
  // (an ESS report passes its other tests too, for their chambers and test codes)
  const loadReportPrefill = async (row, otherRows = []) => {
    setReportPrefill(null);
    if (!row?.id) return;
    const others = otherRows.map((r) => r?.id).filter(Boolean);
    try {
      const res = await axios.get(
        `${serverBaseAddress}/api/ts1/report-context/${row.id}`,
        {
          params: others.length ? { with: others.join(",") } : {},
        },
      );
      setReportPrefill(res.data);
    } catch (error) {
      console.error("Error loading report data:", error);
    }
  };

  const handleGenerateReport = async (rowIndex) => {
    const currentTestRow = testDetailsRows[rowIndex];

    // Prepare comprehensive report data
    const comprehensiveReportData = {
      ...jobcardFields(),

      // Table Data
      eutRows: eutRows || [],
      testRows: testRows || [],
      testDetailsRows: testDetailsRows || [],

      // Current test row for this specific report
      currentTestRow: currentTestRow,
      currentTestRowIndex: rowIndex,
    };

    // Use prepareReportData to format the data and create currentTestEutRows
    const formattedReportData = prepareReportData(comprehensiveReportData);

    // console.log("📋 Comprehensive Report Data (raw):", comprehensiveReportData);
    // console.log(
    //   "✨ Formatted Report Data (with currentTestEutRows):",
    //   formattedReportData
    // );

    // Store data and open config dialog (once its prefill is in)
    setLastReportConfig(null);
    await loadReportPrefill(currentTestRow);
    setPendingReportData(formattedReportData);
    setConfigDialogOpen(true);
  };

  // From a report's panel: open the report dialog for its rows (a new draft)
  const handleGenerateDraftFor = (report) => {
    const indices = (report.testIds || [report.testDetailId])
      .map((id) => testDetailsRows.findIndex((r) => r.id === id))
      .filter((i) => i >= 0);
    if (!indices.length) {
      toast.error(
        "The test rows of this report were not found. Reopen the job card.",
      );
      return;
    }
    if (indices.length > 1) handleGenerateESSTestReport(indices);
    else handleGenerateReport(indices[0]);
  };

  // From the Reports board: the report window opens once the job card and its reports are loaded
  useEffect(() => {
    if (
      !openReportFor ||
      !jobcard ||
      !workflow ||
      !testDetailsRows?.some((r) => r.id === openReportFor)
    )
      return;
    onReportOpened?.();
    handleGenerateDraftFor(
      reportForRow(workflow.reports, openReportFor, workflow.toPrepare) || {
        testDetailId: openReportFor,
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReportFor, jobcard, workflow, testDetailsRows]);

  // The draft from the builder's config: company logo (Report images), the report's photos
  // (kept on the server) and the job card data. Used by "Generate the draft" and the live preview.
  const buildDraft = async (reportConfig) => {
    const testDetailId = pendingReportData?.currentTestRow?.id;
    const [assets, photos] = await Promise.all([
      loadReportAssets({ date: reportConfig.originalReportIssueDateISO }),
      testDetailId ? loadReportPhotos(testDetailId) : Promise.resolve([]),
    ]);
    return GenerateReportDocument(pendingReportData, {
      ...reportConfig,
      assets,
      photos,
      issue: { kind: "draft" },
    });
  };

  // Handler for report config confirmation
  const handleReportConfigConfirm = async (reportConfig) => {
    setConfigDialogOpen(false);

    if (!pendingReportData) {
      alert("No report data available. Please try again.");
      return;
    }

    let made;
    try {
      made = await buildDraft(reportConfig);
    } catch (error) {
      toast.error(errorText(error, "Could not make the report"), {
        autoClose: 10000,
      });
      setConfigDialogOpen(true);
      return;
    }

    try {
      // Store the config for the Previous button
      setLastReportConfig(reportConfig);

      // The draft (marked DRAFT, no signatures)
      const { blob, fileName } = made;

      // Set the preview modal state
      setPreviewDocumentBlob(blob);
      setPreviewFileName(fileName);
      setPreviewModalOpen(true);

      // Record it in the report register (number, ULR, chambers...) for next time
      const testDetailId = pendingReportData.currentTestRow?.id;
      if (testDetailId) {
        axios
          .post(
            `${serverBaseAddress}/api/ts1/report-register/${testDetailId}`,
            {
              reportNumber: reportConfig.testReportNumber,
              ulrNumber:
                reportConfig.reportType === "NABL"
                  ? reportConfig.ulrNumber
                  : "",
              reportType: reportConfig.reportType,
              testCode: reportConfig.testCode,
              issueDate: reportConfig.originalReportIssueDateISO || null,
              chambers: reportConfig.chambers,
              // layout, Table 02 rows, specifications and notes: the next draft starts from them
              content: reportConfig.content,
              // an ESS report covers several test rows
              testIds: (pendingReportData.reportTests || [])
                .map((t) => t.id)
                .filter(Boolean),
              testName: pendingReportData.isESSTest
                ? `ESS: ${(pendingReportData.reportTests || []).map((t) => t.testName).join(", ")}`.slice(
                    0,
                    1000,
                  )
                : pendingReportData.currentTestRow?.testName || "",
            },
          )
          // ...and keep the Word file itself as a version of the report
          .then((res) => {
            if (res.data.warning)
              toast.warning(res.data.warning, { autoClose: 8000 });
            return uploadReportFile(
              testDetailId,
              blob,
              { kind: "draft", source: "generated" },
              fileName,
            );
          })
          .then((saved) => {
            toast.success(
              `Draft saved in Lab Bee (Word version ${saved.version})`,
              { autoClose: 3000 },
            );
            refreshWorkflow();
          })
          .catch((error) => {
            console.error("Error saving the draft:", error);
            toast.error(
              errorText(
                error,
                "The draft was made but could not be saved in Lab Bee",
              ),
            );
          });
      }

      // Don't clear pendingReportData - keep it for Previous button
      // setPendingReportData(null);
    } catch (error) {
      console.error("Error generating report:", error);
      toast.error("Could not generate the report");
      // Don't clear pending data on error either
    }
  };

  // Handler for config dialog cancellation
  const handleReportConfigCancel = () => {
    setConfigDialogOpen(false);
    setPendingReportData(null);
    setReportPrefill(null);
  };

  // Handler for closing preview modal
  const handleClosePreviewModal = () => {
    setPreviewModalOpen(false);
    // Clear the blob after a delay to allow smooth closing animation
    setTimeout(() => {
      setPreviewDocumentBlob(null);
      setPreviewFileName("");
      // Clear all data when fully closing
      setPendingReportData(null);
      setLastReportConfig(null);
    }, 300);
  };

  // Handler for Previous button in preview modal
  const handlePreviewPrevious = () => {
    // Close preview modal
    setPreviewModalOpen(false);
    setPreviewDocumentBlob(null);
    setPreviewFileName("");

    // Reopen config dialog with last config
    setConfigDialogOpen(true);
  };

  // ---------- Attached document handlers ----------

  // Build the serve URL for an attachment (uses the timestamped file basename)
  const getAttachmentUrl = (file) => {
    const fileName = file.file_path.split("/").pop();
    return `${serverBaseAddress}/api/FilesUploaded/${encodeURIComponent(
      fileName,
    )}`;
  };

  // Fetch an attachment and preview it inline in a dialog
  const handleViewAttachment = async (file) => {
    if (!file?.file_path) {
      toast.error("File path not found");
      return;
    }

    const fileName = file.file_name || file.file_path.split("/").pop();
    const fileType = (fileName.split(".").pop() || "").toLowerCase();

    setAttachmentLoading(true);
    setAttachmentName(fileName);
    setAttachmentType(fileType);
    setAttachmentPreviewOpen(true);
    setAttachmentBlob(null);

    try {
      const response = await axios.get(getAttachmentUrl(file), {
        responseType: "blob",
      });
      setAttachmentBlob(response.data);
    } catch (error) {
      console.error("Error loading attachment preview:", error);
      toast.error("Failed to load the attached file");
      setAttachmentPreviewOpen(false);
    } finally {
      setAttachmentLoading(false);
    }
  };

  // Download an attachment as a file
  const handleDownloadAttachment = async (file) => {
    if (!file?.file_path) {
      toast.error("File path not found");
      return;
    }
    try {
      const response = await axios.get(getAttachmentUrl(file), {
        responseType: "blob",
      });
      const downloadUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.setAttribute(
        "download",
        file.file_name || file.file_path.split("/").pop(),
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      console.error("Error downloading attachment:", error);
      toast.error("Failed to download the attached file");
    }
  };

  // Close the attachment preview dialog
  const closeAttachmentPreview = () => {
    setAttachmentPreviewOpen(false);
    setAttachmentBlob(null);
    setAttachmentName("");
    setAttachmentType("");
  };

  //Handle ESS checkbox :
  const handleESSCheckboxChange = (rowIndex, isChecked) => {
    if (isChecked) {
      setSelectedESSTests((prev) => [...prev, rowIndex]);
    } else {
      setSelectedESSTests((prev) => prev.filter((i) => i !== rowIndex));
    }
  };

  //Handle ESS Test Report Generation:
  const handleGenerateESSTestReport = async (indices = null) => {
    const chosen = Array.isArray(indices) ? indices : selectedESSTests;
    // Validation: At least one ESS test must be selected
    if (chosen.length === 0) {
      toast.warning(
        "Please select at least one ESS test to generate the report.",
      );
      return;
    }

    // Get all selected rows data (sorted by index to maintain order)
    const essTestRows = [...chosen]
      .sort((a, b) => a - b)
      .map((index) => testDetailsRows[index]);

    // Create comprehensive ESS report data
    const comprehensiveReportData = {
      ...jobcardFields(),

      // Table Data
      eutRows: eutRows || [],
      testRows: testRows || [],
      testDetailsRows: testDetailsRows || [],

      // ESS Specific Data
      isESSReport: true,
      essTestRows: essTestRows, // Array of all selected ESS tests
      currentTestRow: essTestRows[0], // Primary test for header info
      currentTestRowIndex: [...chosen].sort((a, b) => a - b)[0],
    };

    // Use prepareReportData to format the data
    const formattedReportData = prepareReportData(comprehensiveReportData);

    // Store data and open config dialog
    setLastReportConfig(null);
    await loadReportPrefill(essTestRows[0], essTestRows.slice(1));
    setPendingReportData(formattedReportData);
    setConfigDialogOpen(true);
  };

  return (
    <>
      <Dialog
        fullScreen
        open={open}
        onClose={onClose}
        TransitionComponent={Transition}
        scroll="body"
        PaperProps={{ sx: { bgcolor: "#f4f6fa" } }}
      >
        {/* Header: JC number, customer, status, owner */}
        <DialogTitle
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 3,
            p: 0,
            color: "white",
            background: "linear-gradient(120deg, #002244 0%, #003366 45%, #006699 100%)",
            boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
          }}
        >
          <Box sx={{ px: { xs: 2, sm: 3 }, py: { xs: 1.5, sm: 2 }, pr: 7 }}>
            <Stack direction="row" alignItems="center" spacing={1.5}>
              <Avatar sx={{ bgcolor: "rgba(255,255,255,0.15)", width: 44, height: 44, display: { xs: "none", sm: "flex" } }}>
                <AssignmentIcon />
              </Avatar>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="overline" sx={{ opacity: 0.75, lineHeight: 1.2 }}>
                  {jcCategory || "TS1"} job card
                </Typography>
                <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2, wordBreak: "break-all" }}>
                  {jcNumber}
                </Typography>
                {jobcard?.company_name && (
                  <Typography variant="body2" sx={{ opacity: 0.85 }} noWrap>
                    {jobcard.company_name}
                  </Typography>
                )}
              </Box>
            </Stack>
            <Stack direction="row" spacing={1} sx={{ mt: 1.25, flexWrap: "wrap", rowGap: 1 }}>
              {jcStatus && <Chip size="small" color={STATUS_COLOR[jcStatus] || "default"} label={jcStatus} sx={{ fontWeight: 700 }} />}
              {jobcard?.jc_owner && (
                <Chip size="small" icon={<PersonIcon sx={{ color: "white !important" }} />} label={`Owner: ${jobcard.jc_owner}`} sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }} />
              )}
              {jobcard?.jc_open_date && dayjs(jobcard.jc_open_date).isValid() && (
                <Chip size="small" icon={<EventIcon sx={{ color: "white !important" }} />} label={`Opened ${dayjs(jobcard.jc_open_date).format("DD MMM YYYY")}`} sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }} />
              )}
              {testDetailsRows?.length > 0 && (
                <Chip
                  size="small"
                  icon={<FactCheckIcon sx={{ color: "white !important" }} />}
                  label={`${testDetailsRows.filter((r) => r.endDate).length} of ${testDetailsRows.length} tests ended`}
                  sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }}
                />
              )}
            </Stack>
          </Box>
          <IconButton
            aria-label="close"
            onClick={onClose}
            sx={{ position: "absolute", right: 12, top: 12, color: "white", bgcolor: "rgba(255,255,255,0.12)", "&:hover": { bgcolor: "rgba(255,255,255,0.25)" } }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <Box sx={{ px: { xs: 1, sm: 3 }, pt: 2, pb: 3, maxWidth: 1600, mx: "auto" }}>
        {/* Job card details, in groups */}
        {(() => {
          const details = (primaryJCDetails || []).map((d) => ({ ...d, label: String(d.label).split(": ")[0] }));
          const used = new Set(DETAIL_GROUPS.flatMap((g) => g.labels).concat("Observations"));
          const observations = details.find((d) => d.label === "Observations");
          const other = details.filter((d) => !used.has(d.label));
          return (
            <Grid container spacing={2}>
              {DETAIL_GROUPS.map((g) => (
                <DetailCard key={g.title} title={g.title} icon={g.icon} items={g.labels.map((l) => details.find((d) => d.label === l)).filter(Boolean)} />
              ))}
              {other.length > 0 && <DetailCard title="Other details" icon={<InfoOutlinedIcon fontSize="small" />} items={other} wide />}
              {observations && <DetailCard title="Observations" icon={<NotesIcon fontSize="small" />} items={[{ ...observations, label: "Notes and findings" }]} wide />}
            </Grid>
          );
        })()}

        {/* Job card checklist (TS1) */}
        {workflow && (
          <FinalReleaseBox data={workflow} onChanged={refreshWorkflow} />
        )}
        {workflow && (
          <JCChecklistPanel
            data={workflow}
            jcNumber={jcNumber}
            onChanged={refreshWorkflow}
          />
        )}

        {/* Attached Documents */}
        {attachedFiles && attachedFiles.length > 0 && (
          <TableContainer
            component={Paper}
            sx={sectionSx}
          >
            <Typography sx={sectionTitleSx}>
                    <AttachFileIcon fontSize="small" />
                    Attached Documents
                  </Typography>
            <Table
              size="small"
              aria-label="attached documents table"
              sx={tableSx}
            >
              <TableHead sx={tableHeaderStyle}>
                <TableRow>
                  <TableCell sx={tableCellStyle}>Sl No</TableCell>
                  <TableCell sx={tableCellStyle}>File Name</TableCell>
                  <TableCell sx={tableCellStyle} align="center">
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {attachedFiles.map((file, index) => (
                  <TableRow key={file.id || index}>
                    <TableCell>{index + 1}</TableCell>
                    <TableCell>
                      <Box
                        sx={{ display: "flex", alignItems: "center", gap: 1 }}
                      >
                        <AttachFileIcon fontSize="small" color="action" />
                        {file.file_name || file.file_path?.split("/").pop()}
                      </Box>
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title="View">
                        <IconButton
                          size="small"
                          color="primary"
                          onClick={() => handleViewAttachment(file)}
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Download">
                        <IconButton
                          size="small"
                          color="success"
                          onClick={() => handleDownloadAttachment(file)}
                        >
                          <DownloadIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {jcCategory === "TS1" &&
          (isTS1Testing || isReportsAndScrutiny || isAdminOrAccounts) && (
            <>
              {eutRows && eutRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <Inventory2Icon fontSize="small" />
                    EUT Details
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {eutTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {eutRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell> {index + 1}</TableCell>
                          <TableCell>
                            {" "}
                            {row.nomenclature}
                            {row.eutDescription}
                          </TableCell>
                          <TableCell>{row.qty}</TableCell>
                          <TableCell> {row.partNo}</TableCell>
                          <TableCell>{row.modelNo}</TableCell>
                          <TableCell> {row.serialNo}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {testRows && testRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <PlaylistAddCheckIcon fontSize="small" />
                    Tests Requested
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {testsTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {testRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell>{index + 1}</TableCell>
                          <TableCell>{row.test}</TableCell>
                          <TableCell>{row.nabl}</TableCell>
                          <TableCell>{row.testStandard}</TableCell>
                          <TableCell>{row.testProfile}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {testDetailsRows && testDetailsRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <FactCheckIcon fontSize="small" />
                    Tests Performed
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {testPerformedTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {testDetailsRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell>{index + 1}</TableCell>
                          <TableCell>{row.testName}</TableCell>
                          <TableCell>{row.testChamber}</TableCell>
                          <TableCell>{row.eutSerialNo}</TableCell>
                          <TableCell>{row.standard}</TableCell>
                          <TableCell>{row.testStartedBy}</TableCell>
                          <TableCell>{formatDateTime(row.startDate)}</TableCell>
                          <TableCell>{formatDateTime(row.endDate)}</TableCell>
                          <TableCell>{row.duration}</TableCell>
                          <TableCell>{row.actualTestDuration}</TableCell>
                          <TableCell>{row.unit}</TableCell>
                          <TableCell>{row.testEndedBy}</TableCell>
                          <TableCell>{row.remarks}</TableCell>
                          <TableCell>{nasChip(row.photosOnNas)}</TableCell>
                          <TableCell>{nasChip(row.graphsOnNas)}</TableCell>
                          <TableCell>{row.testReviewedBy}</TableCell>
                          {/* <TableCell>{row.reportPreparationStatus}</TableCell> */}
                          <TableCell>{row.testReportInstructions}</TableCell>
                          <TableCell>{row.reportNumber}</TableCell>
                          <TableCell>{row.preparedBy}</TableCell>
                          <TableCell>{row.nablUploaded}</TableCell>
                          <TableCell>{row.reportStatus}</TableCell>
                          <TableCell>
                            {row.testCategory === "ESS" ? (
                              <Box
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 0.5,
                                }}
                              >
                                {/* Checkbox with tooltip */}
                                <Tooltip
                                  title={
                                    row.endDate === null ||
                                    Number(row.duration) === 0
                                      ? "Complete the test to enable report generation"
                                      : selectedESSTests.includes(index)
                                        ? "Selected for ESS Report"
                                        : "Select this test for ESS Report"
                                  }
                                >
                                  <span>
                                    <Checkbox
                                      checked={selectedESSTests.includes(index)}
                                      disabled={
                                        row.endDate === null ||
                                        Number(row.duration) === 0
                                      }
                                      onChange={(e) =>
                                        handleESSCheckboxChange(
                                          index,
                                          e.target.checked,
                                        )
                                      }
                                      sx={{
                                        "color": selectedESSTests.includes(
                                          index,
                                        )
                                          ? "#9c27b0"
                                          : "inherit",
                                        "&.Mui-checked": {
                                          color: "#9c27b0",
                                        },
                                      }}
                                    />
                                  </span>
                                </Tooltip>

                                {/* Curved arrows pointing to button - show for all selected ESS rows */}
                                {selectedESSTests.includes(index) &&
                                  (() => {
                                    const buttonRowIndex = Math.max(
                                      ...selectedESSTests,
                                    );
                                    const isButtonRow =
                                      index === buttonRowIndex;
                                    const isAboveButton =
                                      index < buttonRowIndex;

                                    return (
                                      <>
                                        {/* Arrow - curves based on position relative to button */}
                                        {isAboveButton ? (
                                          <SouthEastIcon
                                            sx={{
                                              "color": "#d32f2f",
                                              "fontSize": 22,
                                              "animation":
                                                "curveDown 1.5s infinite",
                                              "@keyframes curveDown": {
                                                "0%, 100%": {
                                                  transform: "translate(0, 0)",
                                                },
                                                "50%": {
                                                  transform:
                                                    "translate(3px, 3px)",
                                                },
                                              },
                                            }}
                                          />
                                        ) : isButtonRow ? (
                                          <ArrowForwardIcon
                                            sx={{
                                              "color": "#9c27b0",
                                              "fontSize": 22,
                                              "animation":
                                                "bounceRight 1s infinite",
                                              "@keyframes bounceRight": {
                                                "0%, 100%": {
                                                  transform: "translateX(0)",
                                                },
                                                "50%": {
                                                  transform: "translateX(4px)",
                                                },
                                              },
                                            }}
                                          />
                                        ) : (
                                          <NorthEastIcon
                                            sx={{
                                              "color": "#d32f2f",
                                              "fontSize": 22,
                                              "animation":
                                                "curveUp 1.5s infinite",
                                              "@keyframes curveUp": {
                                                "0%, 100%": {
                                                  transform: "translate(0, 0)",
                                                },
                                                "50%": {
                                                  transform:
                                                    "translate(3px, -3px)",
                                                },
                                              },
                                            }}
                                          />
                                        )}
                                      </>
                                    );
                                  })()}

                                {/* ESS Report Button - Shows ONLY on the last selected row */}
                                {selectedESSTests.length > 0 &&
                                  index === Math.max(...selectedESSTests) && (
                                    <Tooltip
                                      title={`Generate ESS Report with ${selectedESSTests.length} selected test(s)`}
                                    >
                                      <Button
                                        variant="contained"
                                        size="small"
                                        startIcon={<AssignmentIcon />}
                                        onClick={() =>
                                          handleGenerateESSTestReport()
                                        }
                                        sx={{
                                          "backgroundColor": "#9c27b0",
                                          "ml": 0.5,
                                          "whiteSpace": "nowrap",
                                          "boxShadow":
                                            "0 2px 8px rgba(156, 39, 176, 0.4)",
                                          "&:hover": {
                                            backgroundColor: "#7b1fa2",
                                          },
                                        }}
                                      >
                                        ESS Report ({selectedESSTests.length})
                                      </Button>
                                    </Tooltip>
                                  )}
                              </Box>
                            ) : noReportOf(row).noReport ? (
                              // R&D test: no test report needed
                              <Box sx={{ maxWidth: 220 }}>
                                <Chip size="small" color="secondary" variant="outlined" label="No report (R&D)" />
                                {noReportOf(row).reason && (
                                  <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>
                                    {noReportOf(row).reason}
                                  </Typography>
                                )}
                                {row.id && !disableEditButton && (
                                  <Button size="small" sx={{ mt: 0.25 }} onClick={() => saveNoReport(row, false)}>
                                    Report needed
                                  </Button>
                                )}
                              </Box>
                            ) : (
                              <Stack alignItems="center" spacing={0.25}>
                                <Tooltip
                                  title={
                                    row.endDate === null ||
                                    Number(row.duration) === 0
                                      ? "Complete the test to enable report generation"
                                      : "Click to generate report"
                                  }
                                >
                                  <span>
                                    <Button
                                      variant="contained"
                                      onClick={() => handleGenerateReport(index)}
                                      disabled={
                                        row.endDate === null ||
                                        Number(row.duration) === 0
                                      }
                                    >
                                      Report
                                    </Button>
                                  </span>
                                </Tooltip>
                                {row.id && !disableEditButton && (!jcCategory || jcCategory === "TS1") && !reportForRow(workflow?.reports || [], row.id) && (
                                  <Tooltip title="Test done only for R&D: no test report is needed">
                                    <Button size="small" color="secondary" sx={{ fontSize: 11, whiteSpace: "nowrap" }} onClick={() => { setNoReportFor(row); setNoReportReason(""); }}>
                                      No report (R&D)
                                    </Button>
                                  </Tooltip>
                                )}
                              </Stack>
                            )}
                            {workflow && !noReportOf(row).noReport && (
                              <Box sx={{ mt: 0.5 }}>
                                <ReportStageButton
                                  compact
                                  report={reportForRow(
                                    workflow.reports,
                                    row.id,
                                    workflow.toPrepare,
                                  )}
                                  me={workflow.me}
                                  release={workflow.release}
                                  jcNumber={jcNumber}
                                  onChanged={refreshWorkflow}
                                  onGenerateDraft={handleGenerateDraftFor}
                                />
                              </Box>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </>
          )}

        </Box>

        {/* Buttons for Edit/Update, View History, Download, and Close */}
        <Box
          sx={{
            position: "sticky",
            bottom: 0,
            zIndex: 3,
            display: "flex",
            justifyContent: "center",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 0.5,
            pt: 1.25,
            px: 1,
            bgcolor: "rgba(255,255,255,0.92)",
            backdropFilter: "blur(6px)",
            borderTop: "1px solid",
            borderColor: "divider",
            boxShadow: "0 -2px 10px rgba(0,0,0,0.06)",
          }}
        >
          <Tooltip
            title={
              isClosedJc && !canEditClosed
                ? "This job card is closed. Only Administration, the Lab Manager, Accounts, Reports or Quality can edit it."
                : ""
            }
          >
            <span>
              <Button
                sx={{ borderRadius: 3, mx: 0.5, mb: 1, bgcolor: BRAND, "&:hover": { bgcolor: "#002244" } }}
                variant="contained"
                startIcon={<EditIcon />}
                onClick={onEditJC}
                disabled={disableEditButton}
              >
                Edit/Update
              </Button>
            </span>
          </Tooltip>

          {/* View History Button */}
          <Button
            sx={{ borderRadius: 3, mx: 0.5, mb: 1, color: BRAND, borderColor: BRAND }}
            variant="outlined"
            startIcon={<HistoryIcon />}
            onClick={() => setAuditHistoryOpen(true)}
          >
            View Change Log
          </Button>

          {/* Download JC Button */}
          {editJc ? <JobCardComponent id={jcId} /> : null}

          <Button
            sx={{ borderRadius: 3, mx: 0.5, mb: 1, color: "text.secondary" }}
            variant="text"
            startIcon={<CloseIcon />}
            onClick={() => onClose()}
          >
            Close
          </Button>
        </Box>
      </Dialog>

      {/* Report Configuration Dialog */}
      <ReportConfigDialogV2
        open={configDialogOpen}
        onClose={handleReportConfigCancel}
        onConfirm={handleReportConfigConfirm}
        initialConfig={lastReportConfig}
        prefill={reportPrefill}
        testCategory={pendingReportData?.currentTestRow?.testCategory || ""}
        reportTests={pendingReportData?.reportTests || []}
        eutRows={pendingReportData?.currentTestEutRows || []}
        allEutRows={pendingReportData?.eutRows || []}
        eutMatch={pendingReportData?.eutMatch || "serial"}
        testDetailId={pendingReportData?.currentTestRow?.id || null}
        onPreview={
          pendingReportData
            ? (cfg) => buildDraft(cfg).then((r) => r.blob)
            : null
        }
      />

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        open={previewModalOpen}
        onClose={handleClosePreviewModal}
        onPrevious={handlePreviewPrevious}
        documentBlob={previewDocumentBlob}
        fileName={previewFileName}
        title="Test Report Preview"
      />

      {/* Loading indicator shown while an attachment is being fetched */}
      <Dialog
        open={attachmentPreviewOpen && attachmentLoading && !attachmentBlob}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, p: 4 }}>
          <CircularProgress size={24} />
          <Typography variant="body1">Loading document...</Typography>
        </Box>
      </Dialog>

      {/* Attached Document Preview Modal (PDF / Word / image) */}
      {attachmentBlob && (
        <DocumentPreviewModal
          open={attachmentPreviewOpen}
          onClose={closeAttachmentPreview}
          documentBlob={attachmentBlob}
          fileName={attachmentName}
          fileType={attachmentType}
          title="Attached Document"
        />
      )}

      {/* R&D test: no report needed */}
      <Dialog open={!!noReportFor} onClose={() => setNoReportFor(null)} maxWidth="xs" fullWidth>
        <DialogTitle>No report needed (R&amp;D)</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            {noReportFor?.testName || "This test"}: no test report will be prepared. It is left out of the reports to prepare and of
            "Final report issued for every test", so the job card can close without it.
          </Typography>
          <TextField
            label="Remark / reason (optional)"
            value={noReportReason}
            onChange={(e) => setNoReportReason(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            autoFocus
            inputProps={{ maxLength: 1000 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNoReportFor(null)}>Cancel</Button>
          <Button variant="contained" color="secondary" onClick={() => saveNoReport(noReportFor, true, noReportReason)}>
            Mark no report
          </Button>
        </DialogActions>
      </Dialog>

      {/* Audit History Dialog */}
      <AuditHistoryDialog
        open={auditHistoryOpen}
        onClose={() => setAuditHistoryOpen(false)}
        jcNumber={jcNumber}
      />
    </>
  );
}
