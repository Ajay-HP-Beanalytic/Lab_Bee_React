import dayjs from "dayjs";

/**
 * Format date values for display in the report
 * @param {any} dateValue - Date value (can be dayjs, Date, or string)
 * @returns {string} Formatted date string
 */
const formatDate = (dateValue) => {
  if (!dateValue) return "";

  // Handle dayjs objects
  if (dayjs.isDayjs(dateValue)) {
    return dateValue.format("DD-MM-YYYY");
  }

  // Handle Date objects or strings
  const date = dayjs(dateValue);
  if (date.isValid()) {
    return date.format("DD-MM-YYYY");
  }

  return "";
};

/**
 * Format datetime values to extract only test start and end times.
 * @param {any} dateValue - Date value (can be dayjs, DateTime, Date or string)
 * @returns {string} Formatted time string
 */
const formatTime = (dateValue) => {
  if (!dateValue) return "";

  // 12-hour clock with AM/PM ("02:30 PM")
  const date = dayjs.isDayjs(dateValue) ? dateValue : dayjs(dateValue);
  return date.isValid() ? date.format("hh:mm A") : "";
};

/**
 * Duration in words. The job card stores hours ("Duration (Hours)", e.g. "2.50"); a
 * duration whose unit is "Test" is a count, not a time.
 * @param {number|string} hoursValue - Duration in hours
 * @param {string} unit - "Hours" (default) or "Test"
 * @returns {string} Formatted duration string
 */
const formatDuration = (hoursValue, unit = "Hours") => {
  const value = Number(hoursValue);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (String(unit).toLowerCase() === "test") return `${value} test${value === 1 ? "" : "s"}`;
  const minutes = Math.round(value * 60);

  const hours = Math.floor(minutes / 60);
  const mins = Math.floor(minutes % 60);

  if (hours > 0) {
    return `${hours} hour${hours > 1 ? "s" : ""} ${
      mins > 0 ? `${mins} minute${mins !== 1 ? "s" : ""}` : ""
    }`.trim();
  }

  return `${mins} minute${mins !== 1 ? "s" : ""}`;
};

/**
 * Prepares and formats comprehensive job card data for the Word template
 *
 * @param {object} comprehensiveData - Complete job card data from the store
 * @returns {object} Formatted data ready for docxtemplater
 *
 * Returned object includes:
 * - eutRows: All EUT rows from the job card
 * - currentTestEutRows: Filtered EUT rows matching the current test's serial number(s)
 * - testRows: All test rows
 * - testDetailsRows: All test details rows
 * - currentTest_*: Individual fields from the current test row
 */
export const prepareReportData = (comprehensiveData) => {
  // Extract current test row
  const currentTest = comprehensiveData.currentTestRow || {};

  // Format EUT rows for table loop (ALL EUTs)
  const formattedEutRows = (comprehensiveData.eutRows || [])
    .filter((row) => !row.temporary) // Filter out temporary rows
    .map((row, index) => ({
      slNo: index + 1,
      nomenclature: row.nomenclature || "",
      qty: row.qty || "",
      partNo: row.partNo || "",
      modelNo: row.modelNo || "",
      serialNo: row.serialNo || "",
    }));

  // An ESS report covers all the selected tests, in order
  const reportTests = (comprehensiveData.essTestRows || []).length
    ? comprehensiveData.essTestRows
    : [currentTest];

  // Filter EUT rows for CURRENT TEST only (based on currentTest.eutSerialNo);
  // for ESS, the EUTs of all its tests
  const currentTestEutSerialNo = reportTests.map((t) => t.eutSerialNo || "").join(",");

  // Split serial numbers if multiple (comma-separated or semicolon-separated)
  const currentTestSerialNumbers = currentTestEutSerialNo
    .split(/[,;]/) // Split by comma or semicolon
    .map((s) => s.trim()) // Remove whitespace
    .filter((s) => s.length > 0); // Remove empty strings

  // Filter and format EUT rows that match the current test's serial number(s)
  const eutOf = (row, index) => ({
    slNo: index + 1,
    nomenclature: row.nomenclature || "",
    qty: row.qty || "",
    partNo: row.partNo || "",
    modelNo: row.modelNo || "",
    serialNo: row.serialNo || "",
  });
  const matchedEutRows = (comprehensiveData.eutRows || [])
    .filter((row) => !row.temporary) // Filter out temporary rows
    .filter((row) => {
      // Check if this EUT's serial number matches any of the current test's serial numbers
      // (an EUT without a serial number matches nothing - "" is part of every text)
      const rowSerialNo = (row.serialNo || "").trim();
      if (!rowSerialNo) return false;
      return currentTestSerialNumbers.some(
        (testSerial) =>
          rowSerialNo === testSerial ||
          rowSerialNo.includes(testSerial) ||
          testSerial.includes(rowSerialNo)
      );
    })
    .map(eutOf);
  // No serial number matched (e.g. "As attached" or left blank): all the job card's EUTs, so the
  // report is never without them; the report builder says so, and they can be removed there
  const currentTestEutRows = matchedEutRows.length ? matchedEutRows : formattedEutRows;
  const eutMatch = matchedEutRows.length ? "serial" : formattedEutRows.length ? "all" : "none";

  // Format Test rows for table loop
  const formattedTestRows = (comprehensiveData.testRows || [])
    .filter((row) => !row.temporary) // Filter out temporary rows
    .map((row, index) => ({
      slNo: index + 1,
      test: row.test || "",
      nabl: row.nabl || "",
      testStandard: row.testStandard || "",
      testProfile: row.testProfile || "",
    }));

  // A test's profile comes from the job card's Test details (step 1: test, standard, profile):
  // the row with the same standard, else the same test name, else the only row there is
  const normText = (v) => String(v || "").toLowerCase().replace(/\s+/g, " ").trim();
  const profileRows = formattedTestRows.filter((r) => String(r.testProfile).trim());
  const profileOf = (t = {}) => {
    if (t.testProfile) return t.testProfile;
    const std = normText(t.standard);
    const name = normText(t.testName);
    const hit =
      (std && profileRows.find((r) => normText(r.testStandard) === std)) ||
      (name &&
        profileRows.find((r) => {
          const x = normText(r.test);
          return x && (x === name || x.includes(name) || name.includes(x));
        })) ||
      (formattedTestRows.length === 1 ? profileRows[0] : null);
    return hit ? hit.testProfile : "";
  };

  // Format Test Details rows for table loop
  const formattedTestDetailsRows = (comprehensiveData.testDetailsRows || [])
    .filter((row) => !row.temporary) // Filter out temporary rows
    .map((row, index) => ({
      slNo: index + 1,
      testCategory: row.testCategory || "",
      testName: row.testName || "",
      testChamber: row.testChamber || "",
      eutSerialNo: row.eutSerialNo || "",
      standard: row.standard || "",
      testStartedBy: row.testStartedBy || "",
      testEndedBy: row.testEndedBy || "",
      testReviewedBy: row.testReviewedBy || "",
      startDate: formatDate(row.startDate),
      endDate: formatDate(row.endDate),
      duration: formatDuration(row.duration),
      actualTestDuration: formatDuration(row.actualTestDuration, row.unit),
      remarks: row.remarks || "",
      reportNumber: row.reportNumber || "",
      preparedBy: row.preparedBy || "",
      reportStatus: row.reportStatus || "",
    }));

  // Get test category from the current test row
  const currentTestCategory = currentTest.testCategory || "";
  const lowerCategory = currentTestCategory.toLowerCase().trim(); // Added .trim() to remove extra spaces

  // Create conditional flags for test categories
  // These flags will be used by MainReportDocument and TestGraphImages
  const isVibrationTest = lowerCategory.includes("vibration test");

  // Test categories that require Test Graph Table
  // Includes: High Temp, Low Temp, Damp Heat, Altitude, Thermal Cycling, Thermal Shock, CATH
  const isThermalTest =
    lowerCategory.includes("thermal cycling test") ||
    lowerCategory.includes("high temperature test") ||
    lowerCategory.includes("low temperature test") ||
    lowerCategory.includes("cold test") ||
    lowerCategory.includes("damp heat") ||
    lowerCategory.includes("altitude test") ||
    lowerCategory.includes("humidity test") ||
    lowerCategory.includes("thermal shock test") ||
    lowerCategory.includes("salt spray test") ||
    lowerCategory.includes("cath test") ||
    lowerCategory.includes("tropical exposure test") ||
    lowerCategory.includes("mixed gas test") ||
    lowerCategory.includes("ip tests") ||
    lowerCategory.includes("chemical tests");

  //Test categories that requires Vibration document upload wizard and test graph table.
  const isESSTest = lowerCategory.includes("ess");

  // Prepare comprehensive formatted data
  return {
    // ============= Primary Job Card Information =============
    jcNumber: comprehensiveData.jcNumber || "",
    srfNumber: comprehensiveData.srfNumber || "",
    dcNumber: comprehensiveData.dcNumber || "",
    poNumber: comprehensiveData.poNumber || "",
    jcOpenDate: formatDate(comprehensiveData.jcOpenDate),
    srfDate: formatDate(comprehensiveData.srfDate),
    itemReceivedDate: formatDate(comprehensiveData.itemReceivedDate),
    jcCloseDate: formatDate(comprehensiveData.jcCloseDate),
    jcCategory: comprehensiveData.jcCategory || "",
    jcStatus: comprehensiveData.jcStatus || "",

    // ============= Customer Information =============
    companyName: comprehensiveData.companyName || "",
    companyAddress: comprehensiveData.companyAddress || "",
    customerName: comprehensiveData.customerName || "",
    customerEmail: comprehensiveData.customerEmail || "",
    customerNumber: comprehensiveData.customerNumber || "",
    projectName: comprehensiveData.projectName || "",

    // ============= Test Configuration =============
    testCategory: comprehensiveData.testCategory || "",
    testDiscipline: comprehensiveData.testDiscipline || "",
    typeOfRequest: comprehensiveData.typeOfRequest || "",
    jcCreatedBy: comprehensiveData.jcCreatedBy || "",
    testInstructions: comprehensiveData.testInstructions || "",
    sampleCondition: comprehensiveData.sampleCondition || "",
    reportType: comprehensiveData.reportType || "",
    observations: comprehensiveData.observations || "",

    // ============= Conditional Flags for Test Categories =============
    // These flags are based on the CURRENT TEST'S category, not general test category
    isVibrationTest: isVibrationTest,
    isThermalTest: isThermalTest,
    isESSTest: isESSTest,
    isNotVibrationTest: !isVibrationTest,
    isNotThermalTest: !isThermalTest,
    isNotESSTest: !isESSTest,

    // ============= Table Data (for loops in template) =============
    eutRows: formattedEutRows, // ALL EUT rows
    testRows: formattedTestRows,
    testDetailsRows: formattedTestDetailsRows,

    // Filtered EUT rows for current test only
    currentTestEutRows: currentTestEutRows, // Only EUTs used in this specific test
    eutMatch, // "serial": matched by the test's EUT serial no.; "all": none matched, all EUTs; "none"

    // Test start / end of a report of several test rows, the rows in the order they started:
    // ESS from the first vibration run's (RV1) start to the last vibration run's (RV2) end,
    // batches from the first batch's start to the last batch's end. A missing date (or an end
    // before the start) falls back to the earliest start / latest end of all the rows.
    ...(() => {
      const ok = (v) => (v && dayjs(v).isValid() ? dayjs(v) : null);
      const all = (key) => reportTests.map((t) => ok(t[key])).filter(Boolean);
      const earliest = all("startDate").reduce((a, b) => (!a || b.isBefore(a) ? b : a), null);
      const latest = all("endDate").reduce((a, b) => (!a || b.isAfter(a) ? b : a), null);
      // by start date (a row not started yet keeps its place at the end)
      const byStart = reportTests
        .map((t, i) => ({ t, i, at: ok(t.startDate) }))
        .sort((a, b) => (a.at && b.at ? a.at.valueOf() - b.at.valueOf() || a.i - b.i : a.at ? -1 : b.at ? 1 : a.i - b.i))
        .map((x) => x.t);
      const vibration = byStart.filter((t) => /vib/i.test(t.testName || ""));
      const ess = comprehensiveData.isESSReport && vibration.length >= 2;
      const runs = ess ? vibration : byStart;
      let from = ok(runs[0]?.startDate) || earliest;
      let to = ok(runs[runs.length - 1]?.endDate) || latest;
      if (from && to && to.isBefore(from)) [from, to] = [earliest, latest];
      return { report_startDate: from ? formatDate(from) : "", report_endDate: to ? formatDate(to) : "" };
    })(),

    // Tests listed in the report's test table (one for a single test, all for ESS)
    reportTests: reportTests.map((t) => ({
      id: t.id || null,
      testName: t.testName || "",
      testChamber: t.testChamber || "",
      eutSerialNo: t.eutSerialNo || "",
      standard: t.standard || "",
      testProfile: profileOf(t),
      remarks: t.remarks || "",
      testCategory: t.testCategory || "",
      // total duration for Table 02 (the actual duration, else the planned one)
      duration: formatDuration(t.actualTestDuration || t.duration, t.actualTestDuration ? t.unit : "Hours"),
    })),

    // The same rows unformatted (test data page of an ESS sub-test)
    reportTestRows: reportTests.map((t) => ({ ...t, testProfile: profileOf(t) })),

    // ============= Current Test Row (the specific test for this report) =============
    // Store original currentTestRow for direct access
    currentTestRow: { ...currentTest, testProfile: profileOf(currentTest) },

    // Programmatically generate currentTest_* fields with "currentTest_" prefix
    // This allows template-based access while keeping code maintainable
    ...Object.keys(currentTest).reduce((acc, key) => {
      let value = currentTest[key];

      // Apply special formatting for specific field types
      if (key === "startDate" || key === "endDate") {
        // Create formatted date
        acc[`currentTest_${key}`] = formatDate(value);
        // Also create time fields
        if (key === "startDate") {
          acc["currentTest_startTime"] = formatTime(value);
        } else if (key === "endDate") {
          acc["currentTest_endTime"] = formatTime(value);
        }
      } else if (key === "duration") {
        acc[`currentTest_${key}`] = formatDuration(value);
      } else if (key === "actualTestDuration") {
        acc[`currentTest_${key}`] = formatDuration(value, currentTest.unit);
      } else {
        // For all other fields, use value or empty string
        acc[`currentTest_${key}`] = value || "";
      }

      return acc;
    }, {}),

    // ============= Report Metadata =============
    reportGeneratedDate: dayjs().format("DD-MM-YYYY"),
    reportGeneratedTime: dayjs().format("HH:mm:ss"),
  };
};
