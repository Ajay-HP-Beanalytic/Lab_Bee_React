import React, { useContext, useState } from "react";
import { UserContext } from "../Pages/UserContext";
import { Button, Grid } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import HistoryIcon from "@mui/icons-material/History";
import DownloadIcon from "@mui/icons-material/Download";
import AssignmentIcon from "@mui/icons-material/Assignment";
import BusinessIcon from "@mui/icons-material/Business";
import DescriptionIcon from "@mui/icons-material/Description";
import ScienceIcon from "@mui/icons-material/Science";
import NotesIcon from "@mui/icons-material/Notes";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import VerifiedIcon from "@mui/icons-material/Verified";
import PersonIcon from "@mui/icons-material/Person";
import EventIcon from "@mui/icons-material/Event";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import ListAltIcon from "@mui/icons-material/ListAlt";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import dayjs from "dayjs";

import { saveAs } from "file-saver";
import { openEmiJcPreview, generateEmiDocxBlob } from "./EMIJCDocument";
import AuditHistoryDialog from "../components/AuditHistoryDialog";
import {
  DetailCard,
  PreviewDialog,
  SectionTable,
  outlinedButtonSx,
  primaryButtonSx,
  textButtonSx,
} from "../components/PreviewLayout";

// Function to format date
const formatDateTime = (dateString) => {
  const dateValue = dayjs(dateString);
  if (!dateValue.isValid()) {
    return "";
  }

  return dateValue.format("DD/MM/YYYY HH:mm");
};

const STATUS_COLOR = { Open: "warning", Running: "info", Closed: "success", Close: "success" };

// The job card details in groups (labels as EMIJCDashboard gives them)
const DETAIL_GROUPS = [
  { title: "Customer", icon: <BusinessIcon fontSize="small" />, labels: ["Company Name", "Company Address", "Customer Name", "Customer Email", "Contact Number", "Project Name"] },
  { title: "Job card", icon: <DescriptionIcon fontSize="small" />, labels: ["JC Open Date", "Item Received Date", "JC Incharge", "JC Status", "JC Close Date", "Last Updated By"] },
  { title: "Testing", icon: <ScienceIcon fontSize="small" />, labels: ["Sample Condition", "Type of Request", "Report Type", "Slot Duration"] },
  { title: "References", icon: <InfoOutlinedIcon fontSize="small" />, labels: ["Slot Booking ID", "RFQ Number", "Quotation Number", "PO Number"] },
];

// "Label: value" -> {label, value} (split at the first ": " only, so values may hold colons)
const splitDetail = (text) => {
  const s = String(text ?? "");
  const at = s.indexOf(": ");
  return at < 0 ? { label: s, value: "" } : { label: s.slice(0, at), value: s.slice(at + 2).trim() };
};

const EMIJCPreview = ({
  open,
  onClose,
  jcNumber,
  emiPrimaryData,
  primaryJCDetails,
  eutRows,
  testRows,
  testDetailsRows,
  onEdit,
  editJc,
  jcId,
}) => {
  const { loggedInUserDepartment, loggedInUserRole } = useContext(UserContext);

  // State for audit history dialog
  const [emiAuditHistoryOpen, setEmiAuditHistoryOpen] = useState(false);
  const [downloadingWord, setDownloadingWord] = useState(false);

  const isPdfEnabled =
    loggedInUserDepartment === "Administration" ||
    loggedInUserDepartment === "Accounts";

  const handleDirectWordDownload = async () => {
    setDownloadingWord(true);
    try {
      const { blob, jcNumber } = await generateEmiDocxBlob(jcId);
      saveAs(blob, `JC_${jcNumber}.docx`);
    } catch (err) {
      console.error("Error downloading JC:", err);
    } finally {
      setDownloadingWord(false);
    }
  };

  const isTS2Testing = loggedInUserDepartment === "TS2 Testing";
  const isAdminOrAccounts =
    loggedInUserDepartment === "Administration" ||
    loggedInUserDepartment === "Accounts" ||
    loggedInUserDepartment === "Marketing" ||
    loggedInUserRole === "Quality Engineer";

  const isReportsAndScrutiny = loggedInUserDepartment === "Reports & Scrutiny";
  const canSeeTables = isTS2Testing || isAdminOrAccounts || isReportsAndScrutiny;

  let conformityData = {};
  const rawConformityData = emiPrimaryData?.conformityData;
  if (rawConformityData) {
    if (typeof rawConformityData === "string") {
      try {
        conformityData = JSON.parse(rawConformityData);
      } catch (error) {
        conformityData = {};
      }
    } else if (typeof rawConformityData === "object") {
      conformityData = rawConformityData;
    }
  }

  const conformityRows = [
    { label: "Statement of Conformity", value: conformityData.conformityStatement || "" },
    { label: "If Yes Decision Rule", value: conformityData.decisionRuleApplicable || "" },
    { label: "Acceptance Rule", value: conformityData.decisionRuleOption || "" },
    { label: "Performance Criteria", value: conformityData.performanceCriteria || "" },
    {
      label: "Test Result Options",
      value: [
        conformityData.testResultReportRequired ? "Report Required" : null,
        conformityData.testResultReportHardCopy ? "Hard Copy" : null,
        conformityData.certificateRequired ? "Certificate Required" : null,
        conformityData.certificateSoftCopy ? "Soft Copy" : null,
      ]
        .filter(Boolean)
        .join(", "),
    },
    { label: "Customer Witness", value: conformityData.customerWitness || "" },
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ label: `Customer Witness ${n}`, value: conformityData[`customerWitness${n}`] || "" })),
  ].filter((row) => row.value);

  // Job card details, in groups
  const details = (primaryJCDetails || []).map((d) => splitDetail(d.label));
  const used = new Set(DETAIL_GROUPS.flatMap((g) => g.labels).concat("Observations"));
  const observations = details.find((d) => d.label === "Observations");
  const other = details.filter((d) => !used.has(d.label));

  const status = emiPrimaryData?.jcStatus;
  const ended = (testDetailsRows || []).filter((r) => r.testEndDateTime && dayjs(r.testEndDateTime).isValid()).length;
  const chips = [
    status && { label: status, color: STATUS_COLOR[status] || "default" },
    emiPrimaryData?.jcIncharge && { label: `Incharge: ${emiPrimaryData.jcIncharge}`, icon: <PersonIcon /> },
    emiPrimaryData?.jcOpenDate && dayjs(emiPrimaryData.jcOpenDate).isValid() && {
      label: `Opened ${dayjs(emiPrimaryData.jcOpenDate).format("DD MMM YYYY")}`,
      icon: <EventIcon />,
    },
    testDetailsRows?.length > 0 && { label: `${ended} of ${testDetailsRows.length} tests ended`, icon: <FactCheckIcon /> },
  ].filter(Boolean);

  const actions = (
    <>
      <Button sx={primaryButtonSx} variant="contained" startIcon={<EditIcon />} onClick={() => onEdit()}>
        Edit/Update
      </Button>

      <Button sx={outlinedButtonSx} variant="outlined" startIcon={<HistoryIcon />} onClick={() => setEmiAuditHistoryOpen(true)}>
        View Change Log
      </Button>

      {/* View / Download JC */}
      {editJc ? (
        isPdfEnabled ? (
          <Button sx={outlinedButtonSx} variant="outlined" startIcon={<DownloadIcon />} onClick={() => openEmiJcPreview(jcId)}>
            View / Download JC
          </Button>
        ) : (
          <Button sx={outlinedButtonSx} variant="outlined" startIcon={<DownloadIcon />} onClick={handleDirectWordDownload} disabled={downloadingWord}>
            {downloadingWord ? "Downloading…" : "Download"}
          </Button>
        )
      ) : null}

      <Button sx={textButtonSx} variant="text" startIcon={<CloseIcon />} onClick={() => onClose()}>
        Close
      </Button>
    </>
  );

  return (
    <>
      <PreviewDialog
        open={open}
        onClose={onClose}
        overline="TS2 job card"
        title={jcNumber}
        subtitle={emiPrimaryData?.companyName}
        headerIcon={<AssignmentIcon />}
        chips={chips}
        actions={actions}
      >
        <Grid container spacing={2}>
          {DETAIL_GROUPS.map((g) => (
            <DetailCard key={g.title} title={g.title} icon={g.icon} items={g.labels.map((l) => details.find((d) => d.label === l)).filter(Boolean)} />
          ))}
          {other.length > 0 && <DetailCard title="Other details" icon={<InfoOutlinedIcon fontSize="small" />} items={other} wide />}
          {conformityRows.length > 0 && <DetailCard title="Statement of Conformity" icon={<VerifiedIcon fontSize="small" />} items={conformityRows} wide />}
          {observations && <DetailCard title="Observations" icon={<NotesIcon fontSize="small" />} items={[{ ...observations, label: "Notes and findings" }]} wide />}
        </Grid>

        {canSeeTables && (
          <>
            <SectionTable
              title="EUT Details"
              icon={<Inventory2Icon fontSize="small" />}
              headers={["Sl No", "Eut Description", "Quantity", "Part Number", "Model Number", "Serial Number", "Unit Power Rating", "Last Updated By"]}
              rows={(eutRows || []).map((row, i) => [
                i + 1,
                row.eutName,
                row.eutQuantity,
                row.eutPartNumber,
                row.eutModelNumber,
                row.eutSerialNumber,
                row.eutUnitPowerRating,
                row.lastUpdatedBy,
              ])}
            />

            <SectionTable
              title="Tests Requested"
              icon={<ListAltIcon fontSize="small" />}
              headers={["Sl No", "Test Name", "Test Standard", "Test Profile", "Last Updated By"]}
              rows={(testRows || []).map((row, i) => [i + 1, row.testName, row.testStandard, row.testProfile, row.lastUpdatedBy])}
            />

            <SectionTable
              title="Tests Performed"
              icon={<PlaylistAddCheckIcon fontSize="small" />}
              headers={[
                "Sl No",
                "Test Name",
                "EUT Details",
                "EUT Serial Number",
                "Test Standard",
                "Slot Details",
                "Test Started Date & Time",
                "Test Started By",
                "Test Ended Date & Time",
                "Test Ended By",
                "Test Duration (Mins)",
                "Actual Test Duration (Hrs)",
                "Observation Form",
                "Observation Form Data",
                "Observation Form Status",
                "Report Delivery Status",
                "Report Number",
                "Report Prepared By",
                "Report Status",
                "Last Updated By",
              ]}
              rows={(testDetailsRows || []).map((row, i) => [
                i + 1,
                row.testName,
                row.eutName,
                row.eutSerialNumber,
                row.testStandard,
                row.slotDetails,
                formatDateTime(row.testStartDateTime),
                row.testStartedBy,
                formatDateTime(row.testEndDateTime),
                row.testEndedBy,
                row.testDuration,
                row.actualTestDuration,
                row.observationForm,
                row.observationFormData,
                row.observationFormStatus,
                row.reportDeliveryStatus,
                row.reportNumber,
                row.reportPreparedBy,
                row.reportStatus,
                row.lastUpdatedBy,
              ])}
            />
          </>
        )}
      </PreviewDialog>

      {/* Audit History Dialog */}
      <AuditHistoryDialog
        open={emiAuditHistoryOpen}
        onClose={() => setEmiAuditHistoryOpen(false)}
        jcNumber={jcNumber}
        isEmi={true}
      />
    </>
  );
};

export default EMIJCPreview;
