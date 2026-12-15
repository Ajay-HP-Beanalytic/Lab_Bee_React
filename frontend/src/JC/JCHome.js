import { useContext, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Box,
  Button,
  Card,
  Chip,
  Stack,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Typography,
  IconButton,
  Tooltip,
} from "@mui/material";

import { serverBaseAddress } from "../Pages/APIPage";
import axios from "axios";
import { getCurrentMonthYear } from "../functions/UtilityFunctions";
import { DataGrid } from "@mui/x-data-grid";
import DateRangeFilter from "../common/DateRangeFilter";
import JobcardSearch, { searchPeriod } from "../components/JobcardSearch";
import dayjs from "dayjs";
import EmptyCard from "../common/EmptyCard";
import Loader from "../common/Loader";
import { UserContext } from "../Pages/UserContext";
import JCPreview from "./JCPreview";
import { STAGE_TEXT } from "./ReportWorkflow/reportWorkflow";
import { CreatePieChart } from "../functions/DashboardFunctions";
import DeleteIcon from "@mui/icons-material/Delete";
import AddIcon from "@mui/icons-material/Add";
import InsightsIcon from "@mui/icons-material/Insights";
import ConfirmationDialog from "../common/ConfirmationDialog";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import { toast } from "react-toastify";
import RichTextView from "../components/RichTextView";

const STATUS_COLORS = {
  "Open": "warning",
  "Running": "info",
  "Test Completed": "secondary",
  "Closed": "success",
};

export default function JCHome() {
  const location = useLocation();

  const navigate = useNavigate();

  // State variables to hold the data fetched from the database:

  const [jcTableData, setJcTableData] = useState([]); //fetch data from the database & to show inside a table

  const [originalJcTableData, setOriginalJcTableData] = useState([]);

  const [loading, setLoading] = useState(true); //To show loading label

  const [error, setError] = useState(null); //To show error label

  const [filterRow, setFilterRow] = useState([]); //To filter out the table based on search

  const [refresh, setRefresh] = useState(false);
  // Reports of each job card in the table (stage counts, overdue, waiting on me)
  const [reportSummary, setReportSummary] = useState({});

  const { month, year } = getCurrentMonthYear();

  const [jcYear, setJCYear] = useState(year || null);
  const [jcMonth, setJCMonth] = useState(month || null);

  const [availableYears, setAvailableYears] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);

  const [selectedJCDateRange, setSelectedJCDateRange] = useState(null);

  // Search of all job cards (any month): null = not searching, the month view is shown
  const [searchResults, setSearchResults] = useState(null);
  const [searchInfo, setSearchInfo] = useState(null);
  const [searching, setSearching] = useState(false);

  const [filteredJcData, setFilteredJcData] = useState(jcTableData);
  const [statusFilter, setStatusFilter] = useState(""); // "" = all statuses

  const [jcId, setJcId] = useState(null); // Id of the selected job card
  const [openJCPreview, setOpenJCPreview] = useState(false);
  const [openReportFor, setOpenReportFor] = useState(null); // test row whose report window opens with the job card

  const [jcNumberString, setJcumberString] = useState("");
  const [srfNumber, setSrfNumber] = useState("");
  const [srfDate, setSrfDate] = useState(null);
  const [jcOpenDate, setJcOpenDate] = useState(null);
  const [itemReceivedDate, setItemReceivedDate] = useState(null);
  // const [poNumber, setPonumber] = useState("");
  const [jcCategory, setJcCategory] = useState("");
  const [testCategory, setTestCategory] = useState("");
  const [testDiscipline, setTestDiscipline] = useState("");
  const [typeOfRequest, setTypeOfRequest] = useState("");
  const [jcCreatedBy, setJcCreatedBy] = useState("");

  const [companyName, setCompanyName] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [customerNumber, setCustomerNumber] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [testWitnessedBy, setTestWitnessedBy] = useState("");
  const [projectName, setProjectName] = useState("");
  const [testInstructions, setTestInstructions] = useState("");
  const [sampleCondition, setSampleCondition] = useState("");
  const [reportType, setReportType] = useState("");
  // eslint-disable-next-line no-unused-vars
  const [referanceDocs, setReferanceDocs] = useState([]);
  const [jcStatus, setJcStatus] = useState("Open");
  const [jcCloseDate, setJcCloseDate] = useState(null);
  const [observations, setObservations] = useState("");

  const [eutRows, setEutRows] = useState([{ id: 0 }]);
  const [testRows, setTestRows] = useState([{ id: 0 }]);
  const [testDetailsRows, setTestDetailsRows] = useState([
    { id: 0, startDate: null, endDate: null, duration: 0 },
  ]);

  // eslint-disable-next-line no-unused-vars
  const [jcLastModifiedBy, setJcLastModifiedBy] = useState();

  const [editJc, setEditJc] = useState(false);
  const [jobcardRaw, setJobcardRaw] = useState(null);

  const { loggedInUserDepartment, access } = useContext(UserContext);
  const canSeeDashboard = !!access?.isAdmin; // the JC Dashboard is for Administration only
  const canSeeAllocation =
    !!access?.isAdmin || !!access?.menus?.includes("ts1_jc_allocation");

  // State for delete confirmation dialog
  const [openDeleteDialog, setOpenDeleteDialog] = useState(false);
  const [jcToDelete, setJcToDelete] = useState(null);

  // Fetch and update the JC using useEffect
  useEffect(() => {
    if (jcId) {
      axios
        .get(`${serverBaseAddress}/api/jobcard/${jcId}`)
        .then((res) => {
          setJobcardRaw(res.data.jobcard);
          setJcumberString(res.data.jobcard.jc_number);
          setSrfNumber(res.data.jobcard.srf_number);

          const parsedSrfDate = dayjs(res.data.jobcard.srf_date);
          setSrfDate(parsedSrfDate.isValid() ? parsedSrfDate : null);

          const parsedJcStartDate = dayjs(res.data.jobcard.jc_open_date);
          setJcOpenDate(parsedJcStartDate.isValid() ? parsedJcStartDate : null);

          const parsedItemReceivedDate = dayjs(
            res.data.jobcard.item_received_date,
          );
          setItemReceivedDate(
            parsedItemReceivedDate.isValid() ? parsedItemReceivedDate : null,
          );

          // setPonumber(res.data.jobcard.po_number);
          setTestCategory(res.data.jobcard.test_category);
          setTestDiscipline(res.data.jobcard.test_discipline);
          setSampleCondition(res.data.jobcard.sample_condition);
          setReportType(res.data.jobcard.report_type);
          setJcCategory(res.data.jobcard.jc_category);
          setTypeOfRequest(res.data.jobcard.type_of_request);
          setJcCreatedBy(res.data.jobcard.jc_created_by);
          setCompanyName(res.data.jobcard.company_name);
          setCompanyAddress(res.data.jobcard.company_address);
          setCustomerNumber(res.data.jobcard.customer_number);
          setCustomerName(res.data.jobcard.customer_name);
          setCustomerEmail(res.data.jobcard.customer_email);
          setTestWitnessedBy(res.data.jobcard.test_witnessed_by);
          setProjectName(res.data.jobcard.project_name);
          setTestInstructions(res.data.jobcard.test_instructions);
          setReferanceDocs(res.data.jobcard.referance_document);
          setJcStatus(res.data.jobcard.jc_status);
          setJcCloseDate(res.data.jobcard.jc_closed_date);
          setObservations(res.data.jobcard.observations);
          setJcLastModifiedBy(res.data.jobcard.last_updated_by);

          setEutRows(res.data.eut_details);
          setTestRows(res.data.tests);
          setTestDetailsRows(res.data.tests_details);

          setReferanceDocs(res.data.attachments);

          setEditJc(true);
        })
        .catch((error) => console.error(error));
    }
  }, [jcId]);

  const editSelectedJC = (item) => {
    navigate(`/jobcard/${item}`);
  };

  const primaryTS1JCDetailsToPreview = [
    { label: "Company Name", value: `${companyName}` },
    { label: "Company Address", value: `${companyAddress}` },
    { label: "Customer Name", value: `${customerName}` },
    { label: "Customer Email", value: `${customerEmail}` },
    { label: "Contact Number", value: `${customerNumber}` },
    { label: "Test Witnessed By", value: `${testWitnessedBy}` },
    { label: "Project Name", value: `${projectName}` },
    { label: "Test Instructions", value: `${testInstructions}` },
    { label: "SRF Number", value: `${srfNumber}` },
    {
      label: "SRF Date",
      value: srfDate ? dayjs(srfDate).format("DD/MM/YYYY") : "",
    },
    { label: "PO Number", value: jobcardRaw?.po_number || "" },
    { label: "DC Number", value: jobcardRaw?.dcform_number || "" },
    {
      label: "JC Open Date",
      value: jcOpenDate ? dayjs(jcOpenDate).format("DD/MM/YYYY") : "",
    },
    { label: "JC Created By", value: `${jcCreatedBy}` },
    {
      label: "Item Received Date",
      value: `${
        itemReceivedDate ? dayjs(itemReceivedDate).format("DD/MM/YYYY") : ""
      }`,
    },
    { label: "Test Category", value: `${testCategory}` },
    { label: "Test Discipline", value: `${testDiscipline}` },
    { label: "Sample Condition", value: `${sampleCondition}` },
    { label: "Type of Request", value: `${typeOfRequest}` },
    { label: "Report Type", value: `${reportType}` },
    { label: "JC Status", value: `${jcStatus}` },

    {
      label: "JC Close Date",
      value: `${jcCloseDate ? dayjs(jcCloseDate).format("DD/MM/YYYY") : ""}`,
    },
    {
      label: "Observations",
      value: <RichTextView value={observations || ""} />,
      wide: true,
    },
  ];

  // Everyone who can open TS1 job cards (menu access) sees their details
  const primaryJCDetails = primaryTS1JCDetailsToPreview;

  // Simulate fetching jc data from the database
  useEffect(() => {
    // Don't fetch data if no valid month or year is selected
    if (!jcMonth || !jcYear) {
      setLoading(false);
      setJcTableData([]);
      setOriginalJcTableData([]);
      return;
    }

    // Convert month number to short month name format expected by API (if needed)
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const monthName = monthNames[jcMonth - 1];

    // Safety check for valid month name
    if (!monthName) {
      setLoading(false);
      setJcTableData([]);
      setOriginalJcTableData([]);
      return;
    }

    let requiredAPIdata = {
      _fields:
        "jc_number,  jc_open_date, company_name,  jc_status, jc_closed_date, last_updated_by",
      year: jcYear,
      month: monthName,
    };

    const urlParameters = new URLSearchParams(requiredAPIdata).toString();

    const getTestingJcURL =
      `${serverBaseAddress}/api/getPrimaryJCDataOfTS1?` + urlParameters;

    ///////////////////////////////////////////////////////

    if (filterRow.length > 0) {
      setFilterRow(filterRow);
    } else {
      const fetchJCDataFromDatabase = async () => {
        try {
          // Fetch the Testing JC's
          const testingJcResponse = await axios.get(getTestingJcURL);
          setJcTableData(testingJcResponse.data);
          setOriginalJcTableData(testingJcResponse.data);

          setLoading(false);
        } catch (error) {
          console.error("Failed to fetch the data", error);
          setError(error);
          setLoading(false);
        }
      };
      fetchJCDataFromDatabase();
    }
  }, [jcYear, jcMonth, availableMonths, filterRow, refresh, location.state]);

  // Initial data fetching - get all years only
  useEffect(() => {
    const fetchYears = async () => {
      try {
        const response = await axios.get(
          `${serverBaseAddress}/api/getJCDateOptions`,
        );

        if (response.status === 200) {
          const years = response.data.years || [];
          setAvailableYears(years);

          // Set the most recent year (first in DESC order) as default
          if (years.length > 0) {
            const mostRecentYear = years[0]; // Years come in DESC order
            setJCYear(mostRecentYear);
          } else {
            // No data available - use current year
            const currentYear = new Date().getFullYear();
            setJCYear(currentYear);
            setAvailableYears([currentYear]);
          }
        } else {
          setAvailableYears([]);
        }
      } catch (error) {
        console.error("Failed to fetch years", error);
        // Fallback to current year if error
        const currentYear = new Date().getFullYear();
        setJCYear(currentYear);
        setAvailableYears([currentYear]);
      }
    };

    fetchYears();
  }, []);

  // Cascading fetch - get months when year changes
  useEffect(() => {
    const fetchMonthsForYear = async () => {
      if (jcYear) {
        try {
          const response = await axios.get(
            `${serverBaseAddress}/api/getAvailableJCMonthsForYear?year=${jcYear}`,
          );

          if (response.status === 200) {
            const months = response.data || [];
            setAvailableMonths(months);

            // Always set the most recent month for better UX
            if (months.length > 0) {
              // Select the most recent month (highest month number)
              const mostRecentMonth = months.reduce((latest, current) =>
                current.value > latest.value ? current : latest,
              );
              setJCMonth(mostRecentMonth.value);
            } else {
              // No data available - use current month
              const currentMonth = new Date().getMonth() + 1;
              setJCMonth(currentMonth);
            }
          } else {
            setAvailableMonths([]);
          }
        } catch (error) {
          console.error("Failed to fetch months for year", error);
          // Fallback to current month if error
          const currentMonth = new Date().getMonth() + 1;
          setJCMonth(currentMonth);
        }
      }
    };

    fetchMonthsForYear();
  }, [jcYear]);

  //useEffect to filter the table based on the search input
  useEffect(() => {
    setFilteredJcData(searchResults ?? jcTableData);
  }, [jcTableData, searchResults, refresh, location.state]);

  // Reports column: one call for the job cards in the table
  useEffect(() => {
    // the month's job cards, or the search results (any month)
    const jcNumbers = [
      ...new Set(
        (searchResults ?? jcTableData ?? [])
          .map((r) => r.jc_number)
          .filter(Boolean),
      ),
    ];
    if (!jcNumbers.length) return undefined;
    let live = true;
    const load = () =>
      axios
        .post(`${serverBaseAddress}/api/ts1/reports/jc-summary`, { jcNumbers })
        .then((r) => live && setReportSummary(r.data || {}))
        .catch(() => {});
    load();
    window.addEventListener("ts1-reports-changed", load);
    return () => {
      live = false;
      window.removeEventListener("ts1-reports-changed", load);
    };
  }, [jcTableData, searchResults]);

  //If data is loading then show Loading text
  // Opened from the Reports board: show that job card straight away (and its report window)
  useEffect(() => {
    const id = location.state?.openJcId;
    if (!id) return;
    setJcId(id);
    setOpenReportFor(location.state?.openReportFor || null);
    setOpenJCPreview(true);
    navigate(location.pathname, { replace: true, state: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.openJcId]);

  if (loading) {
    return <Loader />;
  }

  //If any error found then show the error
  if (error) {
    return <div>Error: {error.message}</div>;
  }

  //Function to delete the selected JC across database table by admin:
  const handleOpenDeleteSelectedJobcard = (id) => {
    setJcToDelete(id);
    setOpenDeleteDialog(true);
  };

  const handleCloseDeleteDialog = () => {
    setOpenDeleteDialog(false);
    setJcToDelete(null);
  };

  const handleConfirmDelete = async () => {
    if (!jcToDelete) return;

    try {
      const response = await axios.delete(
        `${serverBaseAddress}/api/Jobcard/${jcToDelete}`,
      );

      if (response.status === 200) {
        toast.success("Job-Card deleted successfully");
        setOpenDeleteDialog(false);
        setJcToDelete(null);
        // Refresh the table data
        setRefresh(!refresh);
      }
    } catch (error) {
      console.error("Error deleting Job-Card:", error);
      toast.error(
        error.response?.data?.message ||
          "Failed to delete Job-Card. Please try again.",
      );
    }
  };

  //Table columns
  const columns = [
    {
      field: "serialNumbers",
      headerName: "SL No",
      width: 100,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "jc_number",
      headerName: "JC Number",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "jc_open_date",
      headerName: "JC Open Date",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "company_name",
      headerName: "Company",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "jc_owner",
      headerName: "Owner",
      width: 180,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      renderCell: (params) =>
        params.value ? (
          <Tooltip
            title={
              params.row.jc_support_staff
                ? `Supporting: ${String(params.row.jc_support_staff).split(",").join(", ")}`
                : ""
            }
          >
            <span>{params.value}</span>
          </Tooltip>
        ) : (
          <Typography variant="body2" color="text.secondary" component="span">
            Not assigned
          </Typography>
        ),
    },
    {
      field: "jc_status",
      headerName: "JC Status",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      renderCell: (params) =>
        params.value ? (
          <Chip
            size="small"
            color={
              STATUS_COLORS[
                params.value === "Close" ? "Closed" : params.value
              ] || "default"
            }
            label={params.value}
          />
        ) : (
          ""
        ),
    },
    {
      field: "reports",
      headerName: "Reports",
      width: 230,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      sortable: false,
      renderCell: (params) => {
        const s = reportSummary[params.row.jc_number];
        if (!s) return "";
        // the most urgent open stage first
        const order = [
          "returned",
          "changes_requested",
          "in_review",
          "accepted",
          "to_prepare",
          "prepared",
          "reviewed",
          "draft_sent",
        ];
        const open = order.filter((k) => s.stages[k]);
        const main = open[0];
        return (
          <Tooltip
            title={[
              ...Object.entries(s.stages).map(
                ([k, n]) => `${n} ${STAGE_TEXT[k] || k}`,
              ),
              s.overdue ? `${s.overdue} overdue` : "",
              s.mine ? `${s.mine} waiting on you` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <Box
              sx={{
                display: "flex",
                gap: 0.5,
                alignItems: "center",
                justifyContent: "center",
                flexWrap: "wrap",
              }}
            >
              {main ? (
                <Chip
                  size="small"
                  color={s.overdue ? "error" : s.mine ? "primary" : "default"}
                  variant={s.overdue || s.mine ? "filled" : "outlined"}
                  label={`${s.stages[main]} ${STAGE_TEXT[main].toLowerCase()}${s.overdue ? ` · ${s.overdue} overdue` : ""}`}
                />
              ) : null}
              <Chip
                size="small"
                color={s.final === s.total ? "success" : "default"}
                variant="outlined"
                label={`${s.final}/${s.total} final`}
              />
            </Box>
          </Tooltip>
        );
      },
    },
    {
      field: "jc_closed_date",
      headerName: "JC Closed Date",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "last_updated_by",
      headerName: "Last Updated By",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    // Conditionally add Actions column only for Administration department
    ...(loggedInUserDepartment === "Administration"
      ? [
          {
            field: "actions",
            headerName: "Actions",
            width: 100,
            align: "center",
            headerAlign: "center",
            headerClassName: "custom-header-color",
            renderCell: (params) => (
              <div>
                <IconButton
                  onClick={(e) => {
                    e.stopPropagation(); // Prevent row click event
                    handleOpenDeleteSelectedJobcard(params.row.id);
                  }}
                  color="error"
                  title="Delete Job Card"
                >
                  <DeleteIcon />
                </IconButton>
              </div>
            ),
          },
        ]
      : []),
  ];

  const addSerialNumbersToRows = (data) => {
    return data.map((item, index) => ({
      ...item,
      serialNumbers: index + 1,
    }));
  };

  const statusOf = (row) =>
    row.jc_status === "Close" ? "Closed" : row.jc_status;
  const ts1JcDataWithSerialNumbers = addSerialNumbersToRows(
    statusFilter
      ? filteredJcData.filter((row) => statusOf(row) === statusFilter)
      : filteredJcData,
  );

  // on changing the month-year selection:
  const handleYearOfJC = (event) => {
    const newYear = event.target.value;
    setJCYear(newYear);
    setSelectedJCDateRange(null); // the month view again (and the search follows it)
    // Month update will be handled by useEffect above
  };

  const handleMonthOfJC = (event) => {
    setJCMonth(event.target.value);
    setSelectedJCDateRange(null);
  };

  const openSelectedRowJCData = (item) => {
    setJcId(item.id);
    setOpenJCPreview(true);
  };

  const handleCloseJCPreview = () => {
    setOpenJCPreview(false);
    setOpenReportFor(null);
    setJcId(null);
    setJobcardRaw(null);
  };

  const handleJCDateRangeChange = (selectedJCDateRange) => {
    if (
      selectedJCDateRange &&
      selectedJCDateRange.startDate &&
      selectedJCDateRange.endDate
    ) {
      const formattedDateRange = `${dayjs(selectedJCDateRange.startDate).format(
        "YYYY-MM-DD",
      )} - ${dayjs(selectedJCDateRange.endDate).format("YYYY-MM-DD")}`;
      setSelectedJCDateRange(formattedDateRange);
      fetchJCDataBetweenTwoDates(formattedDateRange);
    } else {
      console.log("Invalid date range format");
      return null;
    }
  };

  // function with api address to fetch the JC details between the two date ranges:
  const fetchJCDataBetweenTwoDates = async (dateRange) => {
    try {
      const testingJCResponse = await axios.get(
        `${serverBaseAddress}/api/getPrimaryTestingJCDataBwTwoDates`,
        {
          params: { selectedJCDateRange: dateRange },
        },
      );
      setJcTableData(testingJCResponse.data);
    } catch (error) {
      console.error("Error fetching JC data:", error);
    }
  };

  // To clear the selected dates or date ranges.
  const handleJCDateRangeClear = () => {
    setSelectedJCDateRange(null);
    setJcTableData(originalJcTableData);
  };

  // Search results of all job cards (null: back to the month view)
  // The search looks in the period shown: the date range if one is picked, else the month
  const jcSearchPeriod = searchPeriod(jcYear, jcMonth, selectedJCDateRange);
  const onSearchResults = (rows, info = null) => {
    setSearchResults(rows);
    setSearchInfo(rows ? info : null);
  };

  //Functiopn to redirect to new jc create page:
  const onClickNewJCButton = () => {
    navigate(`/jobcard`);
  };

  ///Function to get the count of jc status:
  const getJobcardStatusCount = (data) => {
    let jcOpenCount = 0;
    let jcRunningCount = 0;
    let jcClosedCount = 0;
    let jcTestCompletedCount = 0;

    data.forEach((item) => {
      if (item.jc_status !== "") {
        switch (item.jc_status) {
          case "Open":
            jcOpenCount++;
            break;

          case "Running":
            jcRunningCount++;
            break;

          case "Close":
            jcClosedCount++;
            break;

          case "Closed":
            jcClosedCount++;
            break;

          case "Test Completed":
            jcTestCompletedCount++;
            break;

          default:
            break;
        }
      }
    });
    return { jcOpenCount, jcRunningCount, jcClosedCount, jcTestCompletedCount };
  };

  const jcStatusRawData = getJobcardStatusCount(filteredJcData);

  // Prepare data for the pie chart
  const jcStatusData = {
    key: ["Open", "Running", "Close", "Test Completed"],
    value: [
      jcStatusRawData.jcOpenCount,
      jcStatusRawData.jcRunningCount,
      jcStatusRawData.jcClosedCount,
      jcStatusRawData.jcTestCompletedCount,
    ],
  };

  // let jcStatusData = [10, 15, 6, 8];

  const jcStatusPieChart = {
    // labels: ["Open", "Running", "Closed", "Test Completed"],
    labels: jcStatusData.key,
    datasets: [
      {
        // data: jcStatusData,
        data: jcStatusData.value,
        backgroundColor: ["#8cd9b3", "#ff6666", "#4472c4", "#ffc000"],
      },
    ],
  };

  const optionsForJcStatusPieChart = {
    responsive: true,
    //maintainAspectRatio: false, // False will keep the size small. If it's true then we can define the size using aspectRatio
    aspectRatio: 2,
    plugins: {
      legend: {
        position: "top",
        display: true,
      },
      title: {
        display: true,
        text: "Job-Card Status",
        font: {
          family: "Roboto-Bold",
          size: 25,
          weight: "bold",
        },
      },
      subtitle: {
        display: true,
        text: "Monthly Job-Card Status",
        font: {
          family: "Roboto-Regular",
          size: 15,
          weight: "bold",
        },
      },
      datalabels: {
        display: true,
        color: "black",
        fontWeight: "bold",
        font: {
          family: "Roboto-Regular",
          size: 15,
          weight: "bold",
        },
      },
    },
  };

  return (
    <>
      <Card sx={{ width: "100%", p: { xs: 1.5, md: 2.5 } }}>
        <Box display="flex" alignItems="center" gap={2} flexWrap="wrap" mb={2}>
          <Box flex={1} minWidth={220}>
            <Typography variant="h5" fontWeight={700} color="#003366">
              Environmental Testing Job Cards
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Click a job card to see its tests and generate reports
            </Typography>
          </Box>
          {canSeeAllocation && (
            <Button
              variant="outlined"
              startIcon={<AssignmentIndIcon />}
              onClick={() => navigate("/ts1_jc_allocation")}
            >
              JC Allocation
            </Button>
          )}
          {canSeeDashboard && (
            <Button
              variant="outlined"
              startIcon={<InsightsIcon />}
              onClick={() => navigate("/ts1_jc_insights")}
            >
              JC Dashboard
            </Button>
          )}
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={onClickNewJCButton}
          >
            New job card
          </Button>
        </Box>

        <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
          {[
            ["", "All", filteredJcData.length],
            ["Open", "Open", jcStatusRawData.jcOpenCount],
            ["Running", "Running", jcStatusRawData.jcRunningCount],
            [
              "Test Completed",
              "Test completed",
              jcStatusRawData.jcTestCompletedCount,
            ],
            ["Closed", "Closed", jcStatusRawData.jcClosedCount],
          ].map(([value, label, count]) => (
            <Chip
              key={label}
              label={`${label} · ${count}`}
              color={value ? STATUS_COLORS[value] : "primary"}
              variant={statusFilter === value ? "filled" : "outlined"}
              onClick={() => setStatusFilter(value)}
            />
          ))}
        </Stack>

        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} md={8} container alignItems="center" spacing={2}>
            <Grid item xs={12} sm={6} md={4}>
              <FormControl fullWidth>
                <InputLabel>Year</InputLabel>
                <Select
                  label="Year"
                  type="text"
                  value={jcYear}
                  onChange={handleYearOfJC}
                >
                  {availableYears.map((year) => (
                    <MenuItem key={year} value={year}>
                      {year}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>

            <Grid item xs={12} sm={6} md={4}>
              <FormControl fullWidth>
                <InputLabel>Month</InputLabel>
                <Select
                  label="Month"
                  type="text"
                  value={jcMonth}
                  onChange={handleMonthOfJC}
                  disabled={!jcYear}
                >
                  {availableMonths.map((month) => (
                    <MenuItem key={month.value} value={month.value}>
                      {month.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>

            <Grid item xs={12} md={4} container justifyContent="flex-start">
              <DateRangeFilter
                onClickDateRangeSelectDoneButton={handleJCDateRangeChange}
                onClickDateRangeSelectClearButton={handleJCDateRangeClear}
              />
            </Grid>
          </Grid>

          <Grid item xs={12} md={4} container justifyContent="flex-end">
            <JobcardSearch
              lab="ts1"
              period={jcSearchPeriod}
              onResults={onSearchResults}
              onSearching={setSearching}
            />
          </Grid>
        </Grid>
        {(searching || searchInfo) && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            {searching
              ? `Searching the job cards of ${jcSearchPeriod?.label || "this period"}...`
              : searchInfo.error
                ? "The search failed. Try again."
                : `Search results in ${jcSearchPeriod?.label || "this period"}: ${searchResults.length}${searchInfo.more ? "+ (showing the latest 300)" : ""} job card(s) for "${searchInfo.query}". Clear the search to see every job card of the period.`}
          </Typography>
        )}

        {
          <>
            {ts1JcDataWithSerialNumbers.length === 0 ? (
              <EmptyCard message="No JC Found" />
            ) : (
              <Box
                sx={{
                  "height": 500,
                  "width": "100%",
                  "& .custom-header-color": {
                    backgroundColor: "#476f95",
                    color: "whitesmoke",
                    fontWeight: "bold",
                    fontSize: "15px",
                  },
                  "mt": 2,
                }}
              >
                <DataGrid
                  initialState={{
                    sorting: {
                      sortModel: [{ field: "jc_number", sort: "desc" }],
                    },
                  }}
                  rows={ts1JcDataWithSerialNumbers}
                  columns={columns}
                  sx={{ "&:hover": { cursor: "pointer" } }}
                  // onRowClick={(params) => editSelectedJC(params.row)}
                  onRowClick={(params) => openSelectedRowJCData(params.row)}
                  pageSize={5}
                  rowsPerPageOptions={[5, 10, 20]}
                />
              </Box>
            )}

            <Grid container spacing={4} sx={{ mt: 2 }}>
              <Grid item xs={12} sm={6} md={6}>
                <Box
                  sx={{
                    backgroundColor: "#ebf0fa",
                    padding: 2,
                    borderRadius: 5,
                    boxShadow: 2,
                  }}
                >
                  <CreatePieChart
                    data={jcStatusPieChart}
                    options={optionsForJcStatusPieChart}
                  />
                </Box>
              </Grid>
            </Grid>
          </>
        }

        {openJCPreview && (
          <JCPreview
            open={openJCPreview}
            onClose={handleCloseJCPreview}
            jcCategory={jcCategory}
            jcNumber={jcNumberString}
            jcStatus={jcStatus}
            primaryJCDetails={primaryJCDetails}
            eutRows={eutRows}
            testRows={testRows}
            testDetailsRows={testDetailsRows}
            attachedFiles={referanceDocs}
            onEdit={() => editSelectedJC(jcId)}
            editJc={editJc}
            jcId={jcId}
            jobcard={jobcardRaw}
            openReportFor={openReportFor}
            onReportOpened={() => setOpenReportFor(null)}
          />
        )}
      </Card>

      {/* Delete Confirmation Dialog */}
      <ConfirmationDialog
        open={openDeleteDialog}
        onClose={handleCloseDeleteDialog}
        onConfirm={handleConfirmDelete}
        dialogTitle="Delete Job-Card"
        contentText="Are you sure you want to delete this Job-Card? This action will permanently delete the job card and all its associated data (EUT details, test details, and test performed records). This action cannot be undone."
        confirmButtonText="Delete"
        cancelButtonText="Cancel"
      />
    </>
  );
}
