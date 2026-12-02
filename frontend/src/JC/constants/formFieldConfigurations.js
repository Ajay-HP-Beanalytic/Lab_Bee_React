/* eslint-disable no-unused-vars */
import { JOB_CARD_OPTIONS } from "./jobCardConstants";

/**
 * Form field configurations for RenderFormFields component
 * Each configuration defines fields for different sections of the Job Card form
 */

// Customer Information Fields
export const CUSTOMER_INFO_FIELDS = [
  {
    name: "srfDate",
    label: "SRF Date",
    type: "datePicker",
    stateKey: "srfDate",
    setterKey: "setSrfDate",
    width: "100%",
  },
  {
    name: "companyName",
    label: "Company Name",
    type: "textField",
    stateKey: "companyName",
    setterKey: "setCompanyName",
    width: "100%",
  },
  {
    name: "companyAddress",
    label: "Company Address",
    type: "textArea",
    stateKey: "companyAddress",
    setterKey: "setCompanyAddress",
    width: "100%",
    rows: 2,
  },
  {
    name: "customerName",
    label: "Customer Name/Signature",
    type: "textField",
    stateKey: "customerName",
    setterKey: "setCustomerName",
    width: "100%",
  },
  {
    name: "testWitnessedBy",
    label: "Test Witnessed By(Optional)",
    type: "textField",
    stateKey: "testWitnessedBy",
    setterKey: "setTestWitnessedBy",
    width: "100%",
  },
  {
    name: "customerEmail",
    label: "Customer Email",
    type: "textField",
    stateKey: "customerEmail",
    setterKey: "setCustomerEmail",
    width: "100%",
  },
  {
    name: "customerNumber",
    label: "Contact Number",
    type: "textField",
    stateKey: "customerNumber",
    setterKey: "setCustomerNumber",
    width: "100%",
  },
  {
    name: "projectName",
    label: "Project Name",
    type: "textField",
    stateKey: "projectName",
    setterKey: "setProjectName",
    width: "100%",
  },
  {
    name: "testInstructions",
    label: "Instructions during test - (by customer)",
    type: "textArea",
    stateKey: "testInstructions",
    setterKey: "setTestInstructions",
    width: "100%",
    rows: 3,
  },
];

// Test Configuration Fields
export const TEST_CONFIG_FIELDS = [
  {
    name: "testCategory",
    label: "Test Category",
    type: "select",
    stateKey: "testCategory",
    setterKey: "setTestCategory",
    width: "100%",
    options: JOB_CARD_OPTIONS.testCategory,
    showLabel: true,
  },
  {
    name: "testDiscipline",
    label: "Test Discipline",
    type: "select",
    stateKey: "testDiscipline",
    setterKey: "setTestDiscipline",
    width: "100%",
    options: JOB_CARD_OPTIONS.testDiscipline,
    showLabel: true,
  },
  {
    name: "typeOfRequest",
    label: "Type of Request",
    type: "select",
    stateKey: "typeOfRequest",
    setterKey: "setTypeOfRequest",
    width: "100%",
    options: JOB_CARD_OPTIONS.typeOfRequest,
    showLabel: true,
  },
  {
    name: "sampleCondition",
    label: "Sample Condition",
    type: "select",
    stateKey: "sampleCondition",
    setterKey: "setSampleCondition",
    width: "100%",
    options: JOB_CARD_OPTIONS.sampleCondition,
    showLabel: true,
  },
  {
    name: "reportType",
    label: "Report Type",
    type: "select",
    stateKey: "reportType",
    setterKey: "setReportType",
    width: "100%",
    options: JOB_CARD_OPTIONS.reportType,
    showLabel: true,
  },
];

// Job Card Metadata Fields
export const JC_METADATA_FIELDS = [
  {
    name: "dcNumber",
    label: "DC Number",
    type: "textField",
    stateKey: "dcNumber",
    setterKey: "setDcNumber",
    width: "100%",
  },
  {
    name: "poNumber",
    label: "PO Number",
    type: "textField",
    stateKey: "poNumber",
    setterKey: "setPoNumber",
    width: "100%",
  },
  {
    name: "jcOpenDate",
    label: "JC Open Date *", // required to create the job card
    type: "datePicker",
    stateKey: "jcOpenDate",
    setterKey: "setJcOpenDate",
    width: "100%",
  },
  {
    name: "itemReceivedDate",
    label: "Item Received Date *", // required to create the job card
    type: "datePicker",
    stateKey: "itemReceivedDate",
    setterKey: "setItemReceivedDate",
    width: "100%",
  },
];

export const JC_OBSERVATIONS_FIELD = [
  {
    name: "observations",
    label: "Observations",
    type: "richText", // bold / italic / underline / lists (TipTap), stored as HTML
    stateKey: "observations",
    setterKey: "setObservations",
    width: "100%",
    rows: 4,
  },
];

// JC Status Fields - Function to get fields with dynamic user options
export const getJcStatusFields = (
  usersOptions = [],
  loggedInUserRole = "",
  jobcardStatus = null,
  editJc = false,
  // Two-step closing: canCompleteTests = may set Test Completed (TS1: every user who can edit the JC);
  // savedStatus = the status as last saved
  {
    canCompleteTests = loggedInUserRole === "Lab Manager",
    savedStatus = null,
    isAdmin = false,
  } = {},
) => {
  // The Lab Manager closes job cards; Administration may do everything they can
  const isLabManager = loggedInUserRole === "Lab Manager" || isAdmin;

  // Check if JC is closed
  const isClosed = jobcardStatus === "Closed";

  // For non-Lab Manager users, show all status options when JC is closed (but field will be disabled)
  // For other statuses or Lab Manager, filter as before
  // Step 1 (Test Completed) is set or taken back by those who canCompleteTests
  const testsCompletedSaved = savedStatus === "Test Completed";
  const lockedForMe =
    (isClosed && !isLabManager) || (testsCompletedSaved && !canCompleteTests);
  const jcStatusOptions =
    isLabManager || isClosed
      ? JOB_CARD_OPTIONS.jcStatus
      : JOB_CARD_OPTIONS.jcStatus.filter(
          (option) =>
            option.id !== "Closed" &&
            (option.id !== "Test Completed" ||
              canCompleteTests ||
              testsCompletedSaved),
        );

  return [
    // {
    //   name: "jcCreatedBy",
    //   label: "JC Created By",
    //   type: "select",
    //   stateKey: "jcCreatedBy",
    //   setterKey: "setJcCreatedBy",
    //   width: "100%",
    //   options: usersOptions, // Will be populated dynamically from users list
    //   disabled: editJc, // Immutable - can only be set during creation
    // },

    {
      name: "jcStatus",
      label: "JC Status",
      type: "select",
      stateKey: "jcStatus",
      setterKey: "setJcStatus",
      width: "100%",
      options: jcStatusOptions, // Filtered based on user role
      disabled: lockedForMe, // closed: Lab Manager only
      helperText: canCompleteTests
        ? "Test Completed: step 1, by any test engineer once the test checklist is done. Closed: step 2, by the Lab Manager once reports are issued."
        : "Test Completed is set by the job card owner or the Lab Manager.",
    },

    ...(isClosed
      ? [
          {
            name: "jcCloseDate",
            label: "JC Close Date",
            type: "datePicker",
            stateKey: "jcCloseDate",
            setterKey: "setJcCloseDate",
            width: "100%",
            disabled: !isLabManager, // Disable if not Lab Manager
          },
        ]
      : []),
  ];
};
