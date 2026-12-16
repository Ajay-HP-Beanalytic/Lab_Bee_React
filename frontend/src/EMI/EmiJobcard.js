import { useContext, useEffect, useMemo, useState, useCallback } from "react";

import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Divider,
  Stack,
  Step,
  StepButton,
  StepLabel,
  Stepper,
  Tooltip,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import SaveIcon from "@mui/icons-material/Save";
import HistoryIcon from "@mui/icons-material/History";
import TableRowsIcon from "@mui/icons-material/TableRows";
import EventIcon from "@mui/icons-material/Event";
import { FormProvider, useForm } from "react-hook-form";
import ConfirmationDialog from "../common/ConfirmationDialog";
import AuditHistoryDialog from "../components/AuditHistoryDialog";
import { EMIJCContext } from "./EMIJCContext";
import { serverBaseAddress } from "../Pages/APIPage";
import axios from "axios";
import { UserContext } from "../Pages/UserContext";
import { toast } from "react-toastify";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import dayjs from "dayjs";
import EMIJCStepOne from "./StepOne";
import EMIJCStepTwo from "./StepTwo";
import EMIJCStepThree from "./StepThree";

// Same look as the TS1 job card: a summary card with the stepper, the step, and a bar with the
// actions kept at the bottom of the page
const JC_STATUS_COLORS = { Open: "warning", Running: "info", Closed: "success", Close: "success" };
const STEPS = ["SRF Form", "Tests Performed", "JC Status & Observations"];
const filled = (rows, field) => (rows || []).filter((r) => String(r?.[field] ?? "").trim()).length;

export default function EmiJobcard() {
  const { id } = useParams(); // Get jcId from the URL

  const navigate = useNavigate();
  // a new job card opened from a TS2 slot booking (the booking page no longer has a button for it)
  const location = useLocation();
  const fromSlot = !id ? location.state?.fromSlot || "" : "";

  const { loggedInUser, loggedInUserDepartment, loggedInUserRole } =
    useContext(UserContext);
  //Fetch all the form data from 3 steps:
  const {
    initialStepOneFormData,
    initialStepTwoFormData,
    initialStepThreeFormData,
    initialEutTableRows,
    initialTestsTableRows,
    initialTestPerformedTableRows,
    initialDeletedIds,
    stepOneFormData,
    setStepOneFormData,
    stepTwoFormData,
    setStepTwoFormData,
    stepThreeFormData,
    setStepThreeFormData,
    eutTableRows,
    setEutTableRows,
    testsTableRows,
    setTestsTableRows,
    testPerformedTableRows,
    setTestPerformedTableRows,
    deletedEutIds,
    setDeletedEutIds,
    deletedTestIds,
    setDeletedTestIds,
    deletedTestPerformedIds,
    setDeletedTestPerformedIds,
    initialAllocation,
    jcAllocation,
    setJcAllocation,
  } = useContext(EMIJCContext);

  const steps = STEPS;

  const [activeStep, setActiveStep] = useState(0);

  const totalSteps = steps.length;

  const [newJCNumber, setNewJCNumber] = useState("");
  const [editingJCNumber, setEditingJCNumber] = useState("");
  const [jcStatusString, setJcStatusString] = useState("Open");
  const [editingJC, setEditingJC] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  // a new job card left unsaved earlier (the data stays until saved or started again)
  const [draft, setDraft] = useState(null);
  // bumped when everything is cleared: the steps start again with empty forms (each keeps
  // its own form, which would otherwise copy the old values back)
  const [formKey, setFormKey] = useState(0);
  // The steps are shown once the job card (edit) or the slot booking (new from a booking) is
  // loaded: each step copies the shared data into its own form and back, and data arriving after
  // a step is on screen made the two overwrite each other without end (the screen flickered)
  const [loadingData, setLoadingData] = useState(!!id || !!fromSlot);

  // Initialize the form methods using react-hook-form
  const methods = useForm({
    defaultValues: {
      stepOneData: {},
      stepTwoData: {},
      stepThreeData: {},
    },
    mode: "onChange", // Change this based on when you want validation to trigger
  });

  // Performance Criteria (Step One) is mandatory before moving ahead
  const hasPerformanceCriteria =
    String(stepOneFormData?.performanceCriteria || "").trim() !== "";
  const isNextDisabled = activeStep !== totalSteps - 1 && !hasPerformanceCriteria;

  const handleNext = () => setActiveStep((prevStep) => Math.min(prevStep + 1, totalSteps - 1));
  const handleCancel = () => setActiveStep((prevStep) => Math.max(prevStep - 1, 0));
  const handleSave = () => methods.handleSubmit(onSubmitEmiJC)();

  // A check that fails: say what is missing and show the step it is on
  const stop = (step, message) => {
    toast.warning(message);
    setActiveStep(step);
  };

  // Function to submit the  EMI Jobcard data:
  const onSubmitEmiJC = async () => {
    if (!stepTwoFormData.jcOpenDate) {
      return stop(1, "Please Enter Job-Card Open Date in Step 2");
    }

    // Step One validation for required fields
    if (!stepOneFormData.companyName) {
      return stop(0, "Please Enter Company Name in Step 1");
    }

    if (!stepOneFormData.companyAddress) {
      return stop(0, "Please Enter Company Address in Step 1");
    }

    if (!stepOneFormData.customerName) {
      return stop(0, "Please Enter Customer Name in Step 1");
    }

    if (!stepOneFormData.customerEmail) {
      return stop(0, "Please Enter Customer Email in Step 1");
    }

    if (!stepOneFormData.customerPhone) {
      return stop(0, "Please Enter Customer Phone in Step 1");
    }

    if (!hasPerformanceCriteria) {
      return stop(0, "Please Enter the Performance Criteria for Immunity Test in Step 1");
    }

    // Validation for EUT table rows
    for (let i = 0; i < eutTableRows.length; i++) {
      const row = eutTableRows[i];
      if (!row.eutName || row.eutName.trim() === "") {
        return stop(0, `Please Enter EUT Name for Row ${i + 1} in Step 1`);
      }

      if (!row.eutSerialNumber || row.eutSerialNumber.trim() === "") {
        return stop(0, `Please Enter EUT Serial Number for Row ${i + 1} in Step 1`);
      }
    }

    // Validation for Tests table rows:
    for (let i = 0; i < testsTableRows.length; i++) {
      const row = testsTableRows[i];
      if (!row.testName || row.testName.trim() === "") {
        return stop(0, `Please Enter Test Name for Row ${i + 1} in Step 1`);
      }

      if (!row.testStandard || row.testStandard.trim() === "") {
        return stop(0, `Please Enter Test Standard for Row ${i + 1} in Step 1`);
      }

      if (!row.testProfile || row.testProfile.trim() === "") {
        return stop(0, `Please Enter Test Limit for Row ${i + 1} in Step 1`);
      }
    }

    // The dates may be dayjs values or (when loaded from the server) text
    const closedDate = stepThreeFormData?.jcClosedDate ? dayjs(stepThreeFormData.jcClosedDate) : null;
    const openDate = stepTwoFormData?.jcOpenDate ? dayjs(stepTwoFormData.jcOpenDate) : null;
    if (closedDate?.isValid() && openDate?.isValid() && closedDate.isBefore(openDate, "day")) {
      return stop(2, "JC Closed Date cannot be earlier than JC Open Date. Please adjust the dates.");
    }

    const finalData = {
      stepOneData: stepOneFormData,
      eutTableRows,
      testsTableRows,
      stepTwoData: stepTwoFormData,
      testPerformedTableRows,
      stepThreeData: stepThreeFormData,
      loggedInUser,
      loggedInUserDepartment,
      loggedInUserRole,
      deletedEutIds,
      deletedTestIds,
      deletedTestPerformedIds,
    };

    // Add your API call or other submission logic here

    setIsSaving(true);
    try {
      let response;

      // Check if there's an id from URL params to determine if we're editing
      if (id) {
        // If editing an existing Job-Card, make a PUT request to the update endpoint
        response = await axios.put(
          `${serverBaseAddress}/api/EMIJobcard/${id}`,
          finalData
        );
      } else {
        // If creating a new Job-Card, make a POST request to the create endpoint
        response = await axios.post(
          `${serverBaseAddress}/api/EMIJobcard`,
          finalData
        );
      }

      if (response.status === 200) {
        toast.success(
          editingJC
            ? "Job-Card Updated Successfully"
            : "Job-Card Created Successfully"
        );

        // Owner (JC Incharge) and supporting staff: only when changed, with the
        // allocation rules and notifications (the job card itself is saved either way)
        const savedJcNumber = response.data?.jcNumber || editingJCNumber;
        const support = jcAllocation.supportStaff || [];
        const allocationChanged =
          (jcAllocation.owner || "") !== (jcAllocation.savedOwner || "") ||
          support.join(",") !== (jcAllocation.savedSupportStaff || []).join(",");
        if (allocationChanged && savedJcNumber) {
          try {
            await axios.put(`${serverBaseAddress}/api/jc-allocation/ts2/owner`, {
              jcNumber: savedJcNumber,
              owner: jcAllocation.owner || "",
              supportStaff: support,
            });
          } catch (err) {
            toast.warning(`Job-Card saved, but ${err.response?.data?.message || "the owner could not be saved"}`, {
              position: "top-center",
              autoClose: 8000,
            });
          }
        }
        setJcAllocation(initialAllocation);
        setActiveStep(0);

        // Resetting all form data after submission
        setStepOneFormData(initialStepOneFormData);
        setStepTwoFormData(initialStepTwoFormData);
        setStepThreeFormData(initialStepThreeFormData);
        setEutTableRows(initialEutTableRows);
        setTestsTableRows(initialTestsTableRows);
        setTestPerformedTableRows(initialTestPerformedTableRows);
        setDeletedEutIds(initialDeletedIds);
        setDeletedTestIds(initialDeletedIds);
        setDeletedTestPerformedIds(initialDeletedIds);

        navigate("/emi_jc_dashboard");
      }
    } catch (error) {
      console.error("Error submitting Job-Card:", error);
      toast.error(error.response?.data?.message || "Failed to submit Job-Card. Please try again later.");
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    // You can set default values or handle form values persistence here
    methods.reset({
      stepOneData: stepOneFormData,
      stepTwoData: stepTwoFormData,
      stepThreeData: stepThreeFormData,
    });

    // the JC status shown in the summary
    setJcStatusString(stepThreeFormData?.jcStatus || "");
  }, [
    activeStep,
    stepOneFormData,
    stepTwoFormData,
    stepThreeFormData,
    methods,
  ]);

  const populateData = useCallback(
    (data) => {
      const rawConformityData = data.emiPrimaryJCData.conformityData;
      let parsedConformityData = {};
      if (rawConformityData) {
        if (typeof rawConformityData === "string") {
          try {
            parsedConformityData = JSON.parse(rawConformityData);
          } catch (error) {
            parsedConformityData = {};
          }
        } else if (typeof rawConformityData === "object") {
          parsedConformityData = rawConformityData;
        }
      }

      // Populate Step One data (emiEutData and emiTestsData tables)
      setStepOneFormData({
        companyName: data.emiPrimaryJCData.companyName,
        companyAddress: data.emiPrimaryJCData.companyAddress,
        customerName: data.emiPrimaryJCData.customerName,
        customerEmail: data.emiPrimaryJCData.customerEmail,
        customerPhone: data.emiPrimaryJCData.customerNumber,
        projectName: data.emiPrimaryJCData.projectName,
        reportType: data.emiPrimaryJCData.reportType,
        ...parsedConformityData,
      });
      setEutTableRows(data.emiEutData); // populate EUT table
      setTestsTableRows(data.emiTestsData); // populate Tests table

      // Populate Step Two data (emiTestsDetailsData table)
      setStepTwoFormData({
        quoteNumber: data.emiPrimaryJCData.quoteNumber,
        poNumber: data.emiPrimaryJCData.poNumber,
        slotBookingId: data.emiPrimaryJCData.slotBookingId || "",
        rfqNumber: data.emiPrimaryJCData.rfqNumber || "",
        jcOpenDate: data.emiPrimaryJCData.jcOpenDate,
        itemReceivedDate: data.emiPrimaryJCData.itemReceivedDate,
        typeOfRequest: data.emiPrimaryJCData.typeOfRequest,
        sampleCondition: data.emiPrimaryJCData.sampleCondition,
        slotDuration: data.emiPrimaryJCData.slotDuration,
        lastUpdatedBy: data.emiPrimaryJCData.lastUpdatedBy,
      });

      // Owner (JC Incharge) and supporting staff, as saved
      const owner = data.emiPrimaryJCData.jcIncharge || "";
      const supportStaff = String(data.emiPrimaryJCData.jcSupportStaff || "")
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean);
      setJcAllocation({ owner, supportStaff, savedOwner: owner, savedSupportStaff: supportStaff });

      const parsedTestDetailsData = data.emiTestsDetailsData.map(
        (testDetail) => ({
          ...testDetail,
          testStartDateTime: testDetail.testStartDateTime
            ? dayjs(testDetail.testStartDateTime)
            : null,
          testEndDateTime: testDetail.testEndDateTime
            ? dayjs(testDetail.testEndDateTime)
            : null,
        })
      );
      setTestPerformedTableRows(parsedTestDetailsData); // populate Test Details table

      // Populate Step Three data (observations, jcStatus, etc.)
      setStepThreeFormData({
        observations: data.emiPrimaryJCData.observations,
        jcStatus: data.emiPrimaryJCData.jcStatus,
        jcClosedDate: data.emiPrimaryJCData.jcClosedDate,
      });

      // Set the JC Number for editing
      setEditingJCNumber(data.emiPrimaryJCData.jcNumber);
    },
    [
      setStepOneFormData,
      setEutTableRows,
      setTestsTableRows,
      setStepTwoFormData,
      setTestPerformedTableRows,
      setStepThreeFormData,
      setEditingJCNumber,
      setJcAllocation,
    ]
  );

  //Function to fetch the JC Number:
  useEffect(() => {
    const fetchLatestJCNumber = async () => {
      try {
        const response = await axios.get(
          `${serverBaseAddress}/api/getLatestEMIJCNumber`
        );
        if (response.status === 200) {
          // The last number of this month ("2026-2027/11-004"), or "…/11-000" for the first
          const lastJCNumberString = String(response.data[0]?.jcNumber || "");
          const [yearPart, MonthAndNumberPart = ""] = lastJCNumberString.split("/");
          const [monthSection, jcNumberSection] = MonthAndNumberPart.split("-");
          if (!yearPart || !monthSection) return;

          const incrementingJCNumber = parseInt(jcNumberSection, 10) || 0;

          const newJCNumberPart = String(incrementingJCNumber + 1).padStart(
            3,
            "0"
          );

          const formattedNewJCNumber = `${yearPart}/${monthSection}-${newJCNumberPart}`;

          setNewJCNumber(formattedNewJCNumber);
          // Only set editingJC to false if there's no id in the URL
          if (!id) {
            setEditingJC(false);
          }
        } else {
          console.log("Failed to fetch latest JC number");
        }
      } catch (error) {
        console.error("Error fetching latest JC number:", error);
      }
    };

    fetchLatestJCNumber();
  }, [loggedInUser, id]);

  // A new job card does not keep the owner of a job card edited earlier
  useEffect(() => {
    if (!id) setJcAllocation((a) => (a.savedOwner || a.savedSupportStaff.length ? initialAllocation : a));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Everything typed, back to empty
  const clearAll = () => {
    setStepOneFormData(initialStepOneFormData);
    setEutTableRows(initialEutTableRows);
    setTestsTableRows(initialTestsTableRows);
    setStepTwoFormData(initialStepTwoFormData);
    setTestPerformedTableRows(initialTestPerformedTableRows);
    setStepThreeFormData(initialStepThreeFormData);
    setDeletedEutIds(initialDeletedIds);
    setDeletedTestIds(initialDeletedIds);
    setDeletedTestPerformedIds(initialDeletedIds);
    setJcAllocation(initialAllocation);
    setFormKey((k) => k + 1);
  };

  // An edited job card is not kept once the page is left (it would show up as a new one);
  // a new one stays as a draft, offered the next time (as on TS1)
  useEffect(() => {
    if (!id) return undefined;
    return () => clearAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // New job card (not from a booking): offer what was typed earlier
  useEffect(() => {
    if (id || fromSlot) {
      setDraft(null);
      return;
    }
    const company = String(stepOneFormData?.companyName || "").trim();
    const typed = company || filled(eutTableRows, "eutName") || filled(testsTableRows, "testName");
    setDraft(typed ? { company } : null);
    setActiveStep(0);
    // only when the page opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, fromSlot]);

  // Opened from a slot booking: fill the new job card in from the booking. The owner suggested
  // on the booking is applied when this user may assign it (or it is them); otherwise it is shown
  // as the suggestion for the Lab Manager(EMI) / Lab Incharge.
  useEffect(() => {
    if (!fromSlot) return;
    let off = false;
    (async () => {
      try {
        const [slotRes, optRes] = await Promise.all([
          axios.get(`${serverBaseAddress}/api/getEMISlotData/${encodeURIComponent(fromSlot)}`),
          axios.get(`${serverBaseAddress}/api/jc-allocation/ts2/options`).catch(() => ({ data: {} })),
        ]);
        if (off) return;
        const b = slotRes.data?.[0];
        if (!b) {
          toast.error(`Slot booking ${fromSlot} not found`);
          return;
        }
        if (b.jc_number) {
          toast.warning(`Slot booking ${fromSlot} already belongs to job card ${b.jc_number}`, { autoClose: 8000 });
          return;
        }
        const testName = (b.test_name === "custom_test_name" ? b.custom_test_name : b.test_name) || "";
        const testStandard = (b.test_standard === "custom_standard" ? b.custom_standard : b.test_standard) || "";
        const hours = Math.round(parseFloat(b.slot_duration));
        setStepOneFormData({
          companyName: b.company_name || "",
          customerName: b.customer_name || "",
          customerEmail: b.customer_email || "",
          customerPhone: b.customer_phone || "",
        });
        setEutTableRows(initialEutTableRows);
        setTestsTableRows(testName || testStandard ? [{ testName, testStandard, testProfile: "" }] : initialTestsTableRows);
        setStepTwoFormData({
          slotBookingId: b.booking_id,
          jcOpenDate: dayjs(),
          // the job card offers 4 or 8 hour slots
          ...([4, 8].includes(hours) ? { slotDuration: String(hours) } : {}),
        });
        setTestPerformedTableRows([
          {
            testName,
            eutName: "",
            eutSerialNumber: "",
            testMachine: b.chamber_allotted || "",
            testStandard,
            slotDetails: ["Pre-Compliance", "Compliance"].includes(b.slot_type) ? b.slot_type : "",
            testStartDateTime: "",
            testStartedBy: "",
            testEndDateTime: "",
            testEndedBy: "",
            testDuration: "",
            actualTestDuration: "",
            observationForm: "",
            reportDeliveryStatus: "",
            reportNumber: "",
            reportPreparedBy: "",
            reportStatus: "",
          },
        ]);
        setStepThreeFormData(initialStepThreeFormData);
        setDeletedEutIds(initialDeletedIds);
        setDeletedTestIds(initialDeletedIds);
        setDeletedTestPerformedIds(initialDeletedIds);

        const owner = b.jc_owner || "";
        const staff = String(b.jc_support_staff || "")
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean);
        const opts = optRes.data || {};
        const mayApply = !!opts.canAssign || (!!owner && owner === opts.me);
        setJcAllocation({
          ...initialAllocation,
          owner: mayApply ? owner : "",
          supportStaff: mayApply ? staff.filter((n) => n !== owner) : [],
          suggestedOwner: mayApply ? "" : owner,
          suggestedSupport: mayApply ? [] : staff,
        });
        setActiveStep(0);
        toast.info(`Filled in from slot booking ${b.booking_id}. Add the address, EUT and test limits.`, { autoClose: 6000 });
      } catch (error) {
        console.error("Error loading the slot booking:", error);
        toast.error("Could not load the slot booking");
      } finally {
        if (!off) setLoadingData(false);
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromSlot]);

  // Only fetch JC data if there's an id in the URL (edit mode)
  useEffect(() => {
    if (!id) return;

    setEditingJC(true);
    setLoadingData(true);
    let off = false;

    const fetchJCData = async () => {
      try {
        const response = await axios.get(
          `${serverBaseAddress}/api/emi_jobcard/${id}`
        );
        if (!off) populateData(response.data);
      } catch (error) {
        console.error("Error fetching job card data:", error);
      } finally {
        if (!off) setLoadingData(false);
      }
    };

    fetchJCData();
    return () => {
      off = true;
    };
  }, [id, populateData]);

  ///////////////////////////////////////////////////////////////////////////////////////

  // What each step holds, shown under its label
  const stepInfo = useMemo(() => {
    const eut = filled(eutTableRows, "eutName");
    const tests = filled(testsTableRows, "testName");
    const performed = (testPerformedTableRows || []).filter((r) => String(r?.testName ?? "").trim());
    const ended = performed.filter((r) => r.testEndDateTime && dayjs(r.testEndDateTime).isValid()).length;
    return [
      `${eut} EUT · ${tests} test${tests === 1 ? "" : "s"}`,
      performed.length ? `${performed.length} test${performed.length === 1 ? "" : "s"} · ${ended} ended` : "None yet",
      jcStatusString || "Open",
    ];
  }, [eutTableRows, testsTableRows, testPerformedTableRows, jcStatusString]);
  const stepIncomplete = [
    !String(stepOneFormData?.companyName || "").trim() || !hasPerformanceCriteria,
    !stepTwoFormData?.jcOpenDate,
    false,
  ];

  const jcNumber = editingJC ? editingJCNumber : newJCNumber;
  const companyName = String(stepOneFormData?.companyName || "").trim();
  const slotBookingId = String(stepTwoFormData?.slotBookingId || "").trim();
  const lastStep = activeStep === totalSteps - 1;

  // Back to the job cards table. Editing: ask first, then drop the unsaved changes.
  // New job card: what was typed stays as a draft, offered the next time (as on TS1).
  const leavePage = () => (editingJC ? setLeaveOpen(true) : navigate("/emi_jc_dashboard"));
  const confirmLeave = () => {
    setLeaveOpen(false);
    clearAll();
    navigate("/emi_jc_dashboard");
  };

  return (
    <Box sx={{ pb: 0 }}>
      {/* Summary */}
      <Card variant="outlined" sx={{ p: { xs: 1.5, md: 2 }, mb: 1.5 }}>
        <Box display="flex" alignItems="flex-start" gap={2} flexWrap="wrap">
          <Box flex={1} minWidth={240}>
            <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
              <Typography variant="h5" fontWeight={700} color="#003366">
                {editingJC ? "TS2 Job Card" : "New TS2 Job Card"}
              </Typography>
              {editingJC && (
                <Chip size="small" color={JC_STATUS_COLORS[jcStatusString] || "default"} label={jcStatusString || "Open"} />
              )}
              {slotBookingId && (
                <Chip size="small" variant="outlined" color="primary" icon={<EventIcon />} label={`Slot ${slotBookingId}`} />
              )}
            </Box>
            <Stack direction="row" divider={<Divider orientation="vertical" flexItem />} gap={1.5} mt={0.75} flexWrap="wrap">
              <Typography variant="body2">
                <Box component="span" color="text.secondary">
                  JC{" "}
                </Box>
                <b>{jcNumber || "…"}</b>
                {!editingJC && (
                  <Tooltip title="The number is confirmed when you save (someone else may save first)">
                    <Box component="span" color="text.secondary">
                      {" "}
                      (next)
                    </Box>
                  </Tooltip>
                )}
              </Typography>
              {companyName && (
                <Typography variant="body2" fontWeight={600} noWrap maxWidth={320}>
                  {companyName}
                </Typography>
              )}
              {jcAllocation.owner && (
                <Typography variant="body2">
                  <Box component="span" color="text.secondary">
                    Owner{" "}
                  </Box>
                  {jcAllocation.owner}
                </Typography>
              )}
              {editingJC && stepTwoFormData?.lastUpdatedBy && (
                <Typography variant="body2" color="text.secondary">
                  Last updated by {stepTwoFormData.lastUpdatedBy}
                </Typography>
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary">
              ISO/IEC 17025:2017
            </Typography>
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button variant="outlined" startIcon={<TableRowsIcon />} onClick={leavePage}>
              Job cards
            </Button>
            {editingJC && (
              <Button variant="outlined" startIcon={<HistoryIcon />} onClick={() => setAuditOpen(true)}>
                History
              </Button>
            )}
          </Stack>
        </Box>

        {draft && (
          <Alert
            severity="info"
            sx={{ mt: 1.5 }}
            action={
              <Stack direction="row" gap={1}>
                <Button color="inherit" size="small" onClick={() => setDraft(null)}>
                  Continue draft
                </Button>
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    setDraft(null);
                    clearAll();
                    setActiveStep(0);
                  }}
                >
                  Start empty
                </Button>
              </Stack>
            }
          >
            You have an unsaved job card from earlier{draft.company ? ` for ${draft.company}` : ""}.
          </Alert>
        )}

        <Stepper activeStep={activeStep} nonLinear alternativeLabel sx={{ mt: 2 }}>
          {steps.map((label, index) => (
            <Step key={label} completed={false}>
              <StepButton color="inherit" onClick={() => setActiveStep(index)}>
                <StepLabel
                  error={!loadingData && stepIncomplete[index] && activeStep !== index}
                  optional={
                    <Typography variant="caption" color="text.secondary">
                      {stepInfo[index]}
                    </Typography>
                  }
                >
                  {label}
                </StepLabel>
              </StepButton>
            </Step>
          ))}
        </Stepper>
      </Card>

      {loadingData ? (
        <Card variant="outlined" sx={{ p: 3, display: "flex", alignItems: "center", gap: 2 }}>
          <CircularProgress size={22} />
          <Typography>{fromSlot ? `Loading slot booking ${fromSlot}...` : "Loading the job card..."}</Typography>
        </Card>
      ) : (
        <FormProvider {...methods}>
          <Box key={formKey}>
            {activeStep === 0 && <EMIJCStepOne />}
            {activeStep === 1 && <EMIJCStepTwo />}
            {activeStep === 2 && <EMIJCStepThree />}
          </Box>
        </FormProvider>
      )}

      {/* Actions: sticks to the bottom of the page area (as on the TS1 job card) */}
      <Box
        sx={{
          position: "sticky",
          bottom: 0,
          mt: 2,
          px: 2,
          py: 1.25,
          bgcolor: "background.paper",
          borderTop: 1,
          borderColor: "divider",
          boxShadow: "0 -2px 8px rgba(0,0,0,0.08)",
          zIndex: (theme) => theme.zIndex.appBar,
          display: "flex",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Button startIcon={<ArrowBackIcon />} onClick={leavePage}>
          Job cards
        </Button>
        <Box flex={1} />
        <Typography variant="body2" color="text.secondary" sx={{ display: { xs: "none", sm: "block" } }}>
          Step {activeStep + 1} of {totalSteps}
        </Typography>
        <Button variant="outlined" startIcon={<ChevronLeftIcon />} disabled={activeStep === 0} onClick={handleCancel}>
          Previous
        </Button>
        {!lastStep && (
          <Tooltip title={isNextDisabled ? "Enter the Performance Criteria for Immunity Test (SRF Form) first" : ""}>
            <span>
              <Button variant="outlined" endIcon={<ChevronRightIcon />} onClick={handleNext} disabled={isNextDisabled}>
                Next
              </Button>
            </span>
          </Tooltip>
        )}
        <Button
          variant="contained"
          startIcon={isSaving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />}
          onClick={handleSave}
          disabled={isSaving || loadingData || !!draft}
        >
          {editingJC ? "Save changes" : "Create job card"}
        </Button>
      </Box>

      <ConfirmationDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        onConfirm={confirmLeave}
        dialogTitle="Leave without saving?"
        contentText="Changes made to this job card since it was opened will not be saved."
        confirmButtonText="Leave"
        cancelButtonText="Stay"
      />
      {editingJC && <AuditHistoryDialog open={auditOpen} onClose={() => setAuditOpen(false)} jcNumber={editingJCNumber} isEmi={true} />}
    </Box>
  );
}
