import { useContext, useEffect, useState } from "react";
import {
  Box,
  Button,
  Card,
  Divider,
  FormControl,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Typography,
  IconButton,
  Chip,
  Stack,
} from "@mui/material";
import JobcardSearch, { searchPeriod } from "../components/JobcardSearch";
import DateRangeFilter from "../common/DateRangeFilter";
import { getCurrentMonthYear } from "../functions/UtilityFunctions";
import { UserContext } from "../Pages/UserContext";
import EmptyCard from "../common/EmptyCard";
import { DataGrid } from "@mui/x-data-grid";
import { serverBaseAddress } from "../Pages/APIPage";
import axios from "axios";
import { useLocation, useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import EMIJCPreview from "./EMIJCPreview";
import { EMIJCContext } from "./EMIJCContext";
import EMITestNamesAndStandards from "./EMITestNamesAndStandards";
import EMIStandardsManager from "./EMIStandardsManager";
import EMITestNamesManager from "./EMITestNamesManager";
import DeleteIcon from "@mui/icons-material/Delete";
import ConfirmationDialog from "../common/ConfirmationDialog";
import { toast } from "react-toastify";

// Colours of the JC status chips (as on the TS1 job card dashboard)
const STATUS_COLORS = { Open: "warning", Running: "info", Closed: "success" };
const statusOf = (row) => (row.jcStatus === "Close" ? "Closed" : row.jcStatus);

export default function EMIJCDashboard() {
  const location = useLocation();

  const navigate = useNavigate();

  const { loggedInUserDepartment, loggedInUserRole } = useContext(UserContext);
  const {
    initialStepOneFormData,
    initialStepTwoFormData,
    initialStepThreeFormData,
    initialEutTableRows,
    initialTestsTableRows,
    initialTestPerformedTableRows,
    initialDeletedIds,
    setStepOneFormData,
    setStepTwoFormData,
    setStepThreeFormData,
    setEutTableRows,
    setTestsTableRows,
    setTestPerformedTableRows,
    setDeletedEutIds,
    setDeletedTestIds,
    setDeletedTestPerformedIds,
  } = useContext(EMIJCContext);

  const [editJc, setEditJc] = useState(false);
  const [jcId, setJcId] = useState(null);
  const [openJCPreview, setOpenJCPreview] = useState(false);

  const [emiJCTableData, setEmiJCTableData] = useState([]); //fetch data from the database & to show inside a table
  const [originalEmiJCTableData, setOriginalEmiJCTableData] = useState([]);
  const [filteredJcData, setFilteredJcData] = useState(emiJCTableData);
  const [statusFilter, setStatusFilter] = useState(""); // "" = all statuses

  const [filterRow, setFilterRow] = useState([]); //To filter out the table based on search

  const [refresh, setRefresh] = useState(false);

  const { month, year } = getCurrentMonthYear();

  const [jcMonth, setJCMonth] = useState(month);
  const [jcYear, setJCYear] = useState(year);

  const [availableYears, setAvailableYears] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);

  const [selectedJCDateRange, setSelectedJCDateRange] = useState(null);


  const [fetchedEMIJCNumber, setFetchedEMIJCNumber] = useState("");
  const [fetchedEMIJCPrimaryData, setFetchedEMIJCPrimaryData] = useState([]);
  const [fetchedEMIJCEUTData, setFetchedEMIJCEUTData] = useState([]);
  const [fetchedEMIJCTestsData, setFetchedEMIJCTestsData] = useState([]);
  const [fetchedEMIJCTestDetailsData, setFetchedEMIJCTestDetailsData] =
    useState([]);

  // State for delete confirmation dialog
  const [openDeleteDialog, setOpenDeleteDialog] = useState(false);
  const [jcToDelete, setJcToDelete] = useState(null);

  //Function to fetch the data of the selected JC from the database:
  useEffect(() => {
    if (jcId) {
      axios
        .get(`${serverBaseAddress}/api/emi_jobcard/${jcId}`)
        .then((res) => {
          setFetchedEMIJCNumber(res.data.emiPrimaryJCData.jcNumber);
          setFetchedEMIJCPrimaryData(res.data.emiPrimaryJCData);
          setFetchedEMIJCEUTData(res.data.emiEutData);
          setFetchedEMIJCTestsData(res.data.emiTestsData);
          setFetchedEMIJCTestDetailsData(res.data.emiTestsDetailsData);
          setEditJc(true);
        })
        .catch((error) => console.error(error));
    }
  }, [jcId]);

  //Functiopn to redirect to new EMI JC create page:
  const onClickNewEMIJCButton = () => {
    setEditJc(false);
    setJcId(null);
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
    navigate(`/emi_jobcard`);
  };

  // Search of all job cards (any month): null = not searching, the month view is shown
  const [searchResults, setSearchResults] = useState(null);
  const [searchInfo, setSearchInfo] = useState(null);
  const [searching, setSearching] = useState(false);
  // The search looks in the period shown: the date range if one is picked, else the month
  const jcSearchPeriod = searchPeriod(jcYear, jcMonth, selectedJCDateRange);
  const onSearchResults = (rows, info = null) => {
    setSearchResults(rows);
    setSearchInfo(rows ? info : null);
  };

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
        `${serverBaseAddress}/api/EMIJobcard/${jcToDelete}`,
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
      field: "jcNumber",
      headerName: "JC Number",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "jcOpenDate",
      headerName: "JC Open Date",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "companyName",
      headerName: "Company",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "jcStatus",
      headerName: "JC Status",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
      renderCell: (params) =>
        params.value ? <Chip size="small" color={STATUS_COLORS[statusOf(params.row)] || "default"} label={params.value} /> : "",
    },
    {
      field: "jcClosedDate",
      headerName: "JC Closed Date",
      width: 200,
      align: "center",
      headerAlign: "center",
      headerClassName: "custom-header-color",
    },
    {
      field: "lastUpdatedBy",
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

  // the status chips: how many job cards have each status, and the rows of the chosen one
  const statusCounts = (filteredJcData || []).reduce((c, row) => ({ ...c, [statusOf(row)]: (c[statusOf(row)] || 0) + 1 }), {});
  const emiJCDataWithSerialNumbers = addSerialNumbersToRows(
    statusFilter ? filteredJcData.filter((row) => statusOf(row) === statusFilter) : filteredJcData,
  );

  // Simulate fetching jc data from the database
  useEffect(() => {
    // Don't fetch data until months are loaded or if no valid month is selected
    if (availableMonths.length === 0 || !jcMonth || !jcYear) return;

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
    if (!monthName) return;

    let requiredAPIdata = {
      _fields:
        "jcNumber,  jcOpenDate, companyName,  jcStatus, jcClosedDate, lastUpdatedBy",
      year: jcYear,
      month: monthName,
    };

    const urlParameters = new URLSearchParams(requiredAPIdata).toString();

    const getTestingJcURL =
      `${serverBaseAddress}/api/getPrimaryJCDataOfTS2?` + urlParameters;

    ///////////////////////////////////////////////////////

    if (filterRow.length > 0) {
      setFilterRow(filterRow);
    } else {
      const fetchJCDataFromDatabase = async () => {
        try {
          // Fetch the Testing JC's
          const testingJcResponse = await axios.get(getTestingJcURL);
          setEmiJCTableData(testingJcResponse.data);
          setOriginalEmiJCTableData(testingJcResponse.data);
        } catch (error) {
          console.error("Failed to fetch the data", error);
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
          `${serverBaseAddress}/api/getTS2JCDateOptions`,
        );

        if (response.status === 200) {
          setAvailableYears(response.data.years);

          // Set the most recent year (first in DESC order) as default
          if (response.data.years.length > 0) {
            const mostRecentYear = response.data.years[0]; // Years come in DESC order
            setJCYear(mostRecentYear);
          }
        }
      } catch (error) {
        console.error("Failed to fetch years", error);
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
            `${serverBaseAddress}/api/getAvailableTS2JCMonthsForYear?year=${jcYear}`,
          );

          if (response.status === 200) {
            setAvailableMonths(response.data);

            // Always set the most recent month for better UX
            if (response.data.length > 0) {
              // Select the most recent month (highest month number)
              const mostRecentMonth = response.data.reduce((latest, current) =>
                current.value > latest.value ? current : latest,
              );
              setJCMonth(mostRecentMonth.value);
            }
          }
        } catch (error) {
          console.error("Failed to fetch months for year", error);
        }
      }
    };

    fetchMonthsForYear();
  }, [jcYear]);

  //useEffect to filter the table based on the search input
  useEffect(() => {
    setFilteredJcData(searchResults ?? emiJCTableData);
  }, [emiJCTableData, searchResults, refresh, location.state]);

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
    setJcId(null);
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
        `${serverBaseAddress}/api/getPrimaryTS2JCDataBwTwoDates`,
        {
          params: { selectedJCDateRange: dateRange },
        },
      );
      setEmiJCTableData(testingJCResponse.data);
    } catch (error) {
      console.error("Error fetching JC data:", error);
    }
  };

  // To clear the selected dates or date ranges.
  const handleJCDateRangeClear = () => {
    setSelectedJCDateRange(null);
    setEmiJCTableData(originalEmiJCTableData);
  };

  const editSelectedJC = (item) => {
    navigate(`/emi_jobcard/${item}`);
  };

  /////JC Preview:
  const primaryTS2JCDetailsToPreview = [
    // References (shown when filled in)
    ...[
      ["Slot Booking ID", fetchedEMIJCPrimaryData.slotBookingId],
      ["RFQ Number", fetchedEMIJCPrimaryData.rfqNumber],
      ["Quotation Number", fetchedEMIJCPrimaryData.quoteNumber],
      ["PO Number", fetchedEMIJCPrimaryData.poNumber],
    ]
      .filter(([, v]) => String(v ?? "").trim())
      .map(([l, v]) => ({ label: `${l}: ${v}` })),

    { label: `Company Name: ${fetchedEMIJCPrimaryData.companyName}` },
    { label: `Company Address: ${fetchedEMIJCPrimaryData.companyAddress}` },
    { label: `Customer Name: ${fetchedEMIJCPrimaryData.customerName}` },
    { label: `Customer Email: ${fetchedEMIJCPrimaryData.customerEmail}` },
    { label: `Contact Number: ${fetchedEMIJCPrimaryData.customerNumber}` },
    { label: `Project Name: ${fetchedEMIJCPrimaryData.projectName}` },
    {
      label: `JC Open Date: ${
        fetchedEMIJCPrimaryData.jcOpenDate
          ? dayjs(fetchedEMIJCPrimaryData.jcOpenDate).format("DD/MM/YYYY")
          : ""
      }`,
    },
    {
      label: `Item Received Date: ${
        fetchedEMIJCPrimaryData.itemReceivedDate
          ? dayjs(fetchedEMIJCPrimaryData.itemReceivedDate).format("DD/MM/YYYY")
          : ""
      }`,
    },
    { label: `JC Incharge: ${fetchedEMIJCPrimaryData.jcIncharge}` },
    { label: `Sample Condition: ${fetchedEMIJCPrimaryData.sampleCondition}` },
    { label: `Type of Request: ${fetchedEMIJCPrimaryData.typeOfRequest}` },
    { label: `Report Type: ${fetchedEMIJCPrimaryData.reportType}` },
    { label: `JC Status: ${fetchedEMIJCPrimaryData.jcStatus}` },
    {
      label: `JC Close Date: ${
        fetchedEMIJCPrimaryData.jcClosedDate
          ? dayjs(fetchedEMIJCPrimaryData.jcClosedDate).format("DD/MM/YYYY")
          : ""
      } `,
    },
    { label: `Slot Duration: ${fetchedEMIJCPrimaryData.slotDuration}` },
    { label: `Observations: ${fetchedEMIJCPrimaryData.observations}` },
    { label: `Last Updated By: ${fetchedEMIJCPrimaryData.lastUpdatedBy}` },
  ];

  let primaryJCDetails = [];
  if (
    loggedInUserDepartment === "TS2 Testing" ||
    loggedInUserDepartment === "Administration" ||
    loggedInUserDepartment === "Accounts" ||
    loggedInUserDepartment === "Marketing" ||
    loggedInUserDepartment === "Reports & Scrutiny" ||
    loggedInUserRole === "Quality Engineer"
  ) {
    primaryJCDetails = primaryTS2JCDetailsToPreview;
  }

  return (
    <>
      <Box
        sx={{
          display: "flex",
          justifyContent: { xs: "center", md: "flex-end" },
          alignItems: "center",
          mt: { xs: 2, md: 0 }, // Add some margin top on small screens
        }}
      >
        <Button
          sx={{
            borderRadius: 1,
            bgcolor: "orange",
            color: "white",
            borderColor: "black",
            padding: { xs: "8px 16px", md: "6px 12px" }, // Adjust padding for different screen sizes
            fontSize: { xs: "0.875rem", md: "1rem" }, // Adjust font size for different screen sizes
            mb: "10px",
          }}
          variant="contained"
          color="primary"
          onClick={onClickNewEMIJCButton}
        >
          Create new Job-Card
        </Button>
      </Box>

      <Card sx={{ width: "100%", padding: "20px" }}>
        <Grid
          item
          xs={12}
          md={6}
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: { xs: "center", md: "center" },
            mb: "10px",
          }}
        >
          <Box sx={{ width: "100%" }}>
            <Divider>
              <Typography variant="h4" sx={{ color: "#003366" }}>
                {" "}
                EMI-EMC Job-Card Dashboard{" "}
              </Typography>
            </Divider>
          </Box>
        </Grid>

        <Stack direction="row" gap={1} flexWrap="wrap" mb={2}>
          {[
            ["", "All", filteredJcData.length],
            ...Object.keys(STATUS_COLORS).map((st) => [st, st, statusCounts[st] || 0]),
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
                <Select label="Year" value={jcYear} onChange={handleYearOfJC}>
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
            <JobcardSearch lab="ts2" period={jcSearchPeriod} onResults={onSearchResults} onSearching={setSearching} />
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

        {(loggedInUserDepartment === "TS2 Testing" ||
          loggedInUserDepartment === "Administration" ||
          loggedInUserDepartment === "Accounts" ||
          loggedInUserDepartment === "Marketing" ||
          loggedInUserDepartment === "Reports & Scrutiny" ||
          loggedInUserRole === "Quality Engineer") && (
          <>
            {emiJCDataWithSerialNumbers.length === 0 ? (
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
                      sortModel: [{ field: "jcNumber", sort: "desc" }],
                    },
                  }}
                  rows={emiJCDataWithSerialNumbers}
                  columns={columns}
                  sx={{ "&:hover": { cursor: "pointer" } }}
                  onRowClick={(params) => openSelectedRowJCData(params.row)}
                  pageSizeOptions={[25, 50, 100]}
                />
              </Box>
            )}
          </>
        )}

        {openJCPreview && (
          <EMIJCPreview
            open={openJCPreview}
            onClose={handleCloseJCPreview}
            jcNumber={fetchedEMIJCNumber}
            emiPrimaryData={fetchedEMIJCPrimaryData}
            primaryJCDetails={primaryJCDetails}
            eutRows={fetchedEMIJCEUTData}
            testRows={fetchedEMIJCTestsData}
            testDetailsRows={fetchedEMIJCTestDetailsData}
            onEdit={() => editSelectedJC(jcId)}
            editJc={editJc}
            jcId={jcId}
          />
        )}
      </Card>

      <Card sx={{ width: "100%", padding: "20px", mt: "10px" }}>
        <Grid item xs={12}>
          <EMITestNamesAndStandards />
        </Grid>

        <br />
        <Grid container spacing={2}>
          <Grid item xs={12} md={6}>
            <EMIStandardsManager />
          </Grid>

          <Grid item xs={12} md={6}>
            <EMITestNamesManager />
          </Grid>
        </Grid>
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
