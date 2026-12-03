import { useContext, useState, useMemo } from "react";
import { UserContext } from "../Pages/UserContext";
import {
  Box,
  Card,
  CardContent,
  // Divider,
  Grid,
  Typography,
} from "@mui/material";

import useJobCardStore from "./stores/jobCardStore";
import RenderTable from "../functions/RenderTable";

import {
  TEST_PERFORMED_TABLE_COLUMNS,
  ROW_TEMPLATES,
} from "./constants/tableConfigurations";
import {
  // JC_METADATA_FIELDS,
  JC_OBSERVATIONS_FIELD,
} from "./constants/formFieldConfigurations";
import RenderFormFields from "../components/RenderFormFields";

const TEST_SETUP = "TEST SETUP";
const VIB_BOTH = "VIB-1 & VIB-2"; // same text as in the vibration tests' chamber list

export default function TS1StepTwo() {
  const jobcardStore = useJobCardStore();

  // Local state for deleted row IDs
  const [deletedTestDetailsIds, setDeletedTestDetailsIds] = useState([]);

  // Get dynamic options from store
  const testCategoriesOptions = jobcardStore.getTestCategoriesAsOptions();
  const usersOptions = jobcardStore.getUsersAsOptions();

  // "Test Started By" / "Test Ended By": others may only enter their own name in an empty
  // field; once saved, only the Lab Manager or Administration can change it (also checked
  // on the server)
  const { loggedInUser, loggedInUserRole, access } = useContext(UserContext);
  const canSetAnyName = !!access?.isAdmin || loggedInUserRole === "Lab Manager";
  const ownNameOptions = useMemo(() => {
    const mine = usersOptions.filter((o) => o.value === loggedInUser);
    return mine.length ? mine : loggedInUser ? [{ id: "me", label: loggedInUser, value: loggedInUser }] : [];
  }, [usersOptions, loggedInUser]);
  const SAVED_NAME = { testStartedBy: "savedStartedBy", testEndedBy: "savedEndedBy" };
  const isCellDisabled = (column, row) => !canSetAnyName && !!SAVED_NAME[column.id] && !!row?.[SAVED_NAME[column.id]];

  // From this job card's step 1: the EUT serial numbers (all of them together as the
  // first choice when there are several) and the test standards; typing stays allowed
  const uniq = (list) => [...new Set(list.map((v) => String(v || "").trim()).filter(Boolean))];
  const eutSerialOptions = useMemo(() => {
    const serials = uniq((jobcardStore.eutRows || []).filter((r) => !r.temporary).map((r) => r.serialNo));
    return serials.length > 1 ? [serials.join(", "), ...serials] : serials;
  }, [jobcardStore.eutRows]);
  const standardOptions = useMemo(
    () => uniq((jobcardStore.testRows || []).filter((r) => !r.temporary).map((r) => r.testStandard)),
    [jobcardStore.testRows],
  );

  // Update columns with dynamic options based on row data
  const getColumnOptions = (column, row) => {
    const selectedCategory = row?.testCategory;

    if (column.id === "eutSerialNo") {
      return eutSerialOptions;
    } else if (column.id === "standard") {
      return standardOptions;
    } else if (column.id === "testCategory") {
      return testCategoriesOptions;
    } else if (column.id === "testName") {
      // Filter test names based on selected category
      if (selectedCategory) {
        return jobcardStore.getTestNamesByCategory(selectedCategory);
      }
      return [];
    } else if (column.id === "testChamber") {
      // Chambers of the selected category, and "TEST SETUP" for tests on a test setup
      // (flow meters, pressure gauges...), which skip the chamber calibration check
      let chambers = selectedCategory ? jobcardStore.getChambersByCategory(selectedCategory) : [];
      // Both vibration shakers in the list (ESS...): also offer them together, as the
      // vibration tests do; the calibration check splits it into both chambers
      const names = chambers.map((c) => String(c?.value || c));
      const vib = names.filter((n) => /^\s*VIB[\s-]*0*[12]\s*$/i.test(n));
      if (vib.length >= 2 && !names.some((n) => /VIB.*&.*VIB/i.test(n))) {
        const at = Math.max(...vib.map((n) => names.indexOf(n))) + 1;
        chambers = [...chambers.slice(0, at), { id: VIB_BOTH, label: VIB_BOTH, value: VIB_BOTH }, ...chambers.slice(at)];
      }
      return names.includes(TEST_SETUP) ? chambers : [...chambers, TEST_SETUP];
    } else if (column.id === "testStartedBy" || column.id === "testEndedBy") {
      return canSetAnyName ? usersOptions : ownNameOptions;
    } else if (
      column.id === "testReviewedBy" ||
      column.id === "preparedBy"
    ) {
      return usersOptions;
    }
    return column.options || [];
  };

  // Update columns with dynamic options
  const tableColumns = useMemo(() => {
    return TEST_PERFORMED_TABLE_COLUMNS.map((column) => {
      const updatedColumn = { ...column };

      // For category column, set options directly
      if (column.id === "testCategory") {
        updatedColumn.options = testCategoriesOptions;
      } else if (
        column.id === "testStartedBy" ||
        column.id === "testEndedBy" ||
        column.id === "testReviewedBy" ||
        column.id === "preparedBy"
      ) {
        updatedColumn.options = usersOptions;
      }
      // For testName and testChamber, we'll handle dynamically per row
      // So we leave options empty here

      return updatedColumn;
    });
  }, [testCategoriesOptions, usersOptions]);

  return (
    <Box sx={{ mt: 2 }}>
      {/* TEST PERFORMED DETAILS Section */}
      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="h6" sx={{ mb: "20px", color: "#003366" }}>
            TESTS PERFORMED
          </Typography>

          {/* <Grid item xs={12} md={6} lg={6}>
            <RenderFormFields
              fields={JC_METADATA_FIELDS}
              store={jobcardStore}
            />
          </Grid> */}

          {/* <Divider component="hr" sx={{ my: 1 }} /> */}

          <RenderTable
            tableColumns={tableColumns}
            tableRows={jobcardStore.testDetailsRows}
            setTableRows={jobcardStore.setTestDetailsRows}
            rowTemplate={ROW_TEMPLATES.testPerformed}
            deletedIds={deletedTestDetailsIds}
            setDeletedIds={setDeletedTestDetailsIds}
            getColumnOptions={getColumnOptions}
            isCellDisabled={isCellDisabled}
          />
          {!canSetAnyName && (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
              Test Started By / Test Ended By: you can enter only your own name. Once saved, only the Lab Manager or Administration can change it.
            </Typography>
          )}

          <Grid item xs={12} md={6} lg={6} sx={{ mt: "20px" }}>
            <RenderFormFields
              fields={JC_OBSERVATIONS_FIELD}
              store={jobcardStore}
            />
          </Grid>
        </CardContent>
      </Card>
    </Box>
  );
}
