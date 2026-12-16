const { db } = require("./db");

const dayjs = require("dayjs");
const moment = require("moment");

const multer = require("multer");
const path = require("path");
const fs = require("fs");
const fileStorageService = require("./services/fileStorageService");
const { ROW_ORDER, setRowOrder } = require("./jobcardRowOrder");
const { accessOf } = require("./access/accessControl");

// The logged-in user, who must have TS2 job cards (admin: Administration only)
async function ts2User(req, { admin = false } = {}) {
  const me = await accessOf(req.session?.user_id);
  if (!me) throw Object.assign(new Error("Please log in again"), { status: 401 });
  if (admin && !me.isAdmin) throw Object.assign(new Error("Only Administration can do this"), { status: 403 });
  if (!me.isAdmin && !me.menus.includes("ts2_jobcards")) throw Object.assign(new Error("You don't have access to TS2 job cards"), { status: 403 });
  return me;
}

// The logged-in user, who must have the TS2 slot booking (or TS2 job cards)
async function ts2SlotUser(req) {
  const me = await accessOf(req.session?.user_id);
  if (!me) throw Object.assign(new Error("Please log in again"), { status: 401 });
  if (!me.isAdmin && !me.menus.includes("ts2_slot_booking") && !me.menus.includes("ts2_jobcards")) {
    throw Object.assign(new Error("You don't have access to the TS2 slot booking"), { status: 403 });
  }
  return me;
}
const canMakeTs2Jc = (me) => !!me?.isAdmin || !!me?.menus?.includes("ts2_jobcards");

// Slot booking <-> job card link (added to existing databases):
//  - emi_jobcards.slotBookingId: the booking the job card was opened from (or the first one linked)
//  - emi_jobcards.rfqNumber: the customer's RFQ / enquiry number (optional)
//  - emi_slot_table.jc_number: the job card the booking belongs to (several bookings may share one)
//  - emi_slot_table.jc_owner / jc_support_staff: the owner and staff suggested while booking; once
//    the job card exists its own owner counts
const SLOT_LINK_COLUMNS = {
  emi_jobcards: [
    ["slotBookingId", "VARCHAR(255) NULL"],
    ["rfqNumber", "VARCHAR(255) NULL"],
  ],
  emi_slot_table: [
    ["jc_number", "VARCHAR(255) NULL"],
    ["jc_owner", "VARCHAR(255) NULL"],
    ["jc_support_staff", "TEXT NULL"],
  ],
};
let slotLinkReady = false;
let slotLinkAdding = null;
function ensureSlotLinkColumns() {
  if (slotLinkReady) return Promise.resolve();
  if (slotLinkAdding) return slotLinkAdding;
  const q = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
  slotLinkAdding = (async () => {
    let failed = false;
    for (const [table, columns] of Object.entries(SLOT_LINK_COLUMNS)) {
      try {
        const have = await q(
          "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
          [table],
        );
        if (!have.length) {
          failed = true; // table not made yet (first start): try again on the next request
          continue;
        }
        const names = new Set(have.map((c) => c.COLUMN_NAME));
        for (const [name, ddl] of columns) {
          if (names.has(name)) continue;
          await q(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
          console.log(`Added column ${table}.${name}`);
        }
      } catch (err) {
        failed = true;
        console.error(`Could not add the slot link columns to ${table}:`, err.message);
      }
    }
    slotLinkReady = !failed;
  })().finally(() => {
    slotLinkAdding = null;
  });
  return slotLinkAdding;
}

const cleanText = (v, max = 255) => String(v ?? "").trim().slice(0, max);
const cleanNames = (v) =>
  [...new Set((Array.isArray(v) ? v : String(v || "").split(",")).map((n) => String(n || "").trim()).filter(Boolean))].slice(0, 10);

/**
 * Links a slot booking to a job card inside a transaction. Throws 404 when the booking does not
 * exist and 409 when it already belongs to another job card.
 */
async function linkSlotToJc(connection, bookingId, jcNumber) {
  const [rows] = await connection.query(
    "SELECT booking_id, jc_number FROM emi_slot_table WHERE booking_id = ? FOR UPDATE",
    [bookingId],
  );
  if (!rows.length) throw Object.assign(new Error(`Slot booking ${bookingId} not found`), { status: 404 });
  const linked = rows[0].jc_number || "";
  if (linked && linked !== jcNumber) {
    throw Object.assign(new Error(`Slot booking ${bookingId} already belongs to job card ${linked}`), { status: 409 });
  }
  if (!linked) await connection.query("UPDATE emi_slot_table SET jc_number = ? WHERE booking_id = ?", [jcNumber, bookingId]);
}
require("dotenv").config(); // Ensure .env is loaded

// Add the calibration certificate columns to an existing emi_calibrations_table
// (older databases won't have them). Idempotent: ignores "duplicate column".
function migrateEmiCalibrationCertificateColumns() {
  const columns = [
    "ADD COLUMN calibration_certificate_name VARCHAR(1000)",
    "ADD COLUMN calibration_certificate_path VARCHAR(2000)",
  ];

  columns.forEach((columnDef) => {
    db.query(`ALTER TABLE emi_calibrations_table ${columnDef}`, (error) => {
      // 1060 = duplicate column name -> already migrated, safe to ignore
      if (error && error.errno !== 1060) {
        console.log(
          "Error adding EMI calibration certificate column:",
          error.sqlMessage || error,
        );
      }
    });
  });
}

function emiJobcardsAPIs(app, io, labbeeUsers) {
  // Ensure the calibration certificate columns exist on startup
  migrateEmiCalibrationCertificateColumns();
  // and the slot booking <-> job card columns (tried again on use if the tables are not made yet)
  setTimeout(() => ensureSlotLinkColumns().catch(() => {}), 3000);

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  function convertDateTime(originalTimestamp) {
    if (!originalTimestamp) {
      return "";
    }
    const dateObject = new Date(originalTimestamp);
    const year = dateObject.getFullYear();
    const month = String(dateObject.getMonth() + 1).padStart(2, "0"); // Month is zero-indexed
    const day = String(dateObject.getDate()).padStart(2, "0");
    const hours = String(dateObject.getHours()).padStart(2, "0");
    const minutes = String(dateObject.getMinutes()).padStart(2, "0");

    return `${year}-${month}-${day} ${hours}:${minutes}`;
  }

  // Helper to normalize dates to YYYY-MM-DD for comparisons
  function normalizeDateForComparison(dateValue) {
    if (!dateValue) return "";

    try {
      const dateObject = new Date(dateValue);
      if (isNaN(dateObject.getTime())) return String(dateValue);

      const year = dateObject.getFullYear();
      const month = String(dateObject.getMonth() + 1).padStart(2, "0");
      const day = String(dateObject.getDate()).padStart(2, "0");

      return `${year}-${month}-${day}`;
    } catch (error) {
      return String(dateValue);
    }
  }

  function normalizeJsonForComparison(value) {
    if (value === null || value === undefined || value === "") return "";

    try {
      const parsedValue =
        typeof value === "string" ? JSON.parse(value) : value || {};
      const sortedObject = {};
      Object.keys(parsedValue)
        .sort()
        .forEach((key) => {
          sortedObject[key] = parsedValue[key];
        });
      return JSON.stringify(sortedObject);
    } catch (error) {
      return String(value);
    }
  }

  function buildConformityData(stepOneData = {}) {
    const conformityKeys = [
      "conformityStatement",
      "decisionRuleApplicable",
      "decisionRuleOptionStandardRequirement",
      "decisionRuleOptionIncludesLabUncertainty",
      "decisionRuleOption",
      "performanceCriteria",
      "testResultReportRequired",
      "testResultReportHardCopy",
      "certificateRequired",
      "certificateSoftCopy",
      "customerWitness",
      "customerWitness1",
      "customerWitness2",
      "customerWitness3",
      "customerWitness4",
      "customerWitness5",
      "customerWitness6",
    ];

    const conformityData = {};
    for (const key of conformityKeys) {
      if (stepOneData[key] !== undefined) {
        conformityData[key] = stepOneData[key];
      }
    }

    return Object.keys(conformityData).length > 0 ? conformityData : null;
  }

  const getCurrentYearAndMonth = () => {
    const currentDate = new Date();
    const currentYear = currentDate.getFullYear();
    const currentMonth = currentDate.getMonth() + 1; // Adding 1 because months are zero-indexed

    return { currentYear, currentMonth };
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  /**
   * Helper Function: Log changes to Audit Trail
   *
   * @param {string} tableName - Table where change occurred (e.g., 'emi_jobcards', 'emi_tests_details_table')
   * @param {number} recordId - Primary key ID of the changed record
   * @param {string} jcNumber - Job Card number for filtering
   * @param {string} fieldName - Field/column that changed (null for CREATE/DELETE)
   * @param {string} actionType - 'CREATE', 'UPDATE', 'DELETE', 'STATUS_CHANGE'
   * @param {string} oldValue - Value before change (null for CREATE)
   * @param {string} newValue - Value after change (null for DELETE)
   * @param {string} changedBy - Username who made the change
   * @param {string} userRole - User's role
   * @param {string} userDepartment - User's department
   * @param {string} ipAddress - IP address (optional)
   */
  const logAuditTrail = async (
    tableName,
    recordId,
    jcNumber,
    fieldName,
    actionType,
    oldValue,
    newValue,
    changedBy,
    userRole,
    userDepartment,
    ipAddress = null,
  ) => {
    try {
      // Convert complex objects to JSON strings for storage
      const oldVal =
        typeof oldValue === "object" ? JSON.stringify(oldValue) : oldValue;
      const newVal =
        typeof newValue === "object" ? JSON.stringify(newValue) : newValue;

      const sql = `
        INSERT INTO emi_job_card_audit_trail (
          table_name,
          record_id,
          jc_number,
          field_name,
          action_type,
          old_value,
          new_value,
          changed_by,
          user_role,
          user_department,
          ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;

      const values = [
        tableName,
        recordId,
        jcNumber,
        fieldName,
        actionType,
        oldVal,
        newVal,
        changedBy,
        userRole,
        userDepartment,
        ipAddress,
      ];

      await db.promise().query(sql, values);
    } catch (error) {
      console.error("❌ Error logging to audit trail:", error);
      // Don't throw - audit logging shouldn't break the main operation
    }
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  /**
   * Helper Function: Update parent job card's lastUpdatedBy field
   * Called whenever child table data (EUT, tests, test details) is modified
   *
   * @param {string} jcNumber - Job Card number
   * @param {string} updatedBy - Username who made the change
   */
  const updateParentEMIJobCardLastModified = async (
    jcNumber,
    updatedBy,
    connection = null,
  ) => {
    try {
      const sql = `UPDATE emi_jobcards SET lastUpdatedBy = ? WHERE jcNumber = ?`;
      if (connection) {
        await connection.query(sql, [updatedBy, jcNumber]);
      } else {
        await db.promise().query(sql, [updatedBy, jcNumber]);
      }
    } catch (error) {
      console.error(
        `❌ Error updating parent EMI JC lastUpdatedBy for ${jcNumber}:`,
        error,
      );
      // Don't throw - this shouldn't break the main operation
    }
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  // API to fetch audit trail for a specific Job Card
  app.get("/api/emi/jobcard/audittrail/:jc_number", async (req, res) => {
    const { jc_number } = req.params;

    if (!jc_number) {
      return res.status(400).json({
        success: false,
        message: "Job Card number is required",
      });
    }

    try {
      // Decode the JC number (it might contain slashes which are URL encoded)
      const decodedJcNumber = decodeURIComponent(jc_number);

      const sql = `
        SELECT 
          id,
          table_name,
          field_name,
          action_type,
          old_value,
          new_value,
          changed_by,
          user_role,
          changed_at
        FROM emi_job_card_audit_trail
        WHERE jc_number = ?
        ORDER BY changed_at DESC
      `;

      const [rows] = await db.promise().query(sql, [decodedJcNumber]);

      return res.status(200).json({
        success: true,
        auditTrail: rows,
      });
    } catch (error) {
      console.error("Error fetching audit trail:", error);
      return res.status(500).json({
        success: false,
        message: "Internal server error fetching audit history",
      });
    }
  });

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  // Function to store the notifications to the table:
  const saveNotificationToDatabase = async (
    message,
    receivedAt,
    usersToBeNotified,
    sender,
  ) => {
    const query = `
      INSERT INTO notifications_table (message, receivedAt, users_to_be_notified, notification_sent_by)
      VALUES (?, ?, ?, ?)
    `;

    const formattedDateTime = moment(receivedAt).format("YYYY-MM-DD HH:mm:ss");
    const values = [
      message,
      formattedDateTime,
      usersToBeNotified.join(","),
      sender,
    ];
    // Assuming you're using a MySQL connection pool
    try {
      await db.execute(query, values);
      // console.log("Notification saved to the database successfully");
    } catch (err) {
      console.error("Error saving notification to the database:", err);
    }
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  const usersToNotifyEMIJCCreation = JSON.parse(
    process.env.USERS_TO_BE_NOTIFY_ABOUT_TS2_JC_CREATION,
  );

  app.post("/api/EMIJobcard", async (req, res) => {
    let me;
    try {
      me = await ts2User(req);
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }
    const loggedInUser = me.user.name;
    const {
      stepOneData = {},
      eutTableRows,
      testsTableRows,
      stepTwoData = {},
      testPerformedTableRows,
      stepThreeData = {},
    } = req.body;

    const {
      companyName,
      companyAddress,
      customerName,
      customerEmail,
      customerPhone,
      projectName,
      reportType,
    } = stepOneData;
    const conformityData = buildConformityData(stepOneData);

    // Destructure fields from each step's data
    const {
      quoteNumber,
      poNumber,
      jcOpenDate,
      itemReceivedDate,
      typeOfRequest,
      sampleCondition,
      slotDuration,
      jcIncharge,
    } = stepTwoData;
    const slotBookingId = cleanText(stepTwoData.slotBookingId);
    const rfqNumber = cleanText(stepTwoData.rfqNumber);

    const { observations, jcClosedDate, jcStatus } = stepThreeData;

    const { id } = req.body;

    // const formattedSrfDate = srfDate
    //   ? dayjs(srfDate).format("YYYY-MM-DD")
    //   : null;
    const formattedItemReceivedDate = itemReceivedDate
      ? dayjs(itemReceivedDate).format("YYYY-MM-DD")
      : null;
    const formattedOpenDate = jcOpenDate
      ? dayjs(jcOpenDate).format("YYYY-MM-DD")
      : null;
    const formattedCloseDate = jcClosedDate
      ? dayjs(jcClosedDate).format("YYYY-MM-DD")
      : null;

    let connection;
    try {
      // Establish a connection
      await ensureSlotLinkColumns();
      connection = await db.promise().getConnection();

      // Start a transaction
      await connection.beginTransaction();

      // Extract financial year and month part
      const { currentYear, currentMonth } = getCurrentYearAndMonth();
      let finYear =
        currentMonth > 3
          ? `${currentYear}-${currentYear + 1}/${currentMonth}`
          : `${currentYear - 1}-${currentYear}/${currentMonth}`;

      let newSequenceNumber;

      const [recentJCs] = await connection.query(
        `SELECT jcNumber FROM emi_jobcards WHERE jcNumber LIKE ? ORDER BY jcNumber DESC LIMIT 1`,
        [`${finYear}-%`],
      );

      if (recentJCs.length > 0) {
        // Extract the sequence number part from the last job card number
        const lastJcNumber = recentJCs[0].jcNumber;
        const lastSequence = parseInt(lastJcNumber.split("-")[2], 10);
        newSequenceNumber = lastSequence + 1;
      } else {
        newSequenceNumber = 1;
      }

      // Generate the new jcNumber and srfNumber
      const newJcNumber = `${finYear}-${newSequenceNumber
        .toString()
        .padStart(3, "0")}`;
      // const newSrfNumber = `BEA/TR/SRF/${newJcNumber}`;

      const sql = `INSERT INTO emi_jobcards(
              jcNumber, quoteNumber, poNumber, jcOpenDate, itemReceivedDate, typeOfRequest, sampleCondition, slotDuration, 
              companyName, companyAddress, customerName, customerEmail, customerNumber, projectName, reportType, conformityData, jcIncharge, jcStatus, jcClosedDate, 
              observations, lastUpdatedBy, slotBookingId, rfqNumber) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

      const jcValues = [
        newJcNumber,
        quoteNumber || "",
        poNumber || "",
        formattedOpenDate || null,
        formattedItemReceivedDate || null,
        typeOfRequest || "",
        sampleCondition || "",
        slotDuration || "",
        companyName || "",
        companyAddress || "",
        customerName || "",
        customerEmail || "",
        customerPhone || "",
        projectName || "",
        reportType || "",
        conformityData ? JSON.stringify(conformityData) : null,
        jcIncharge || "",
        jcStatus || "",
        formattedCloseDate || null,
        observations || "",
        // jcLastModifiedBy || loggedInUser,
        loggedInUser,
        slotBookingId || null,
        rfqNumber || null,
      ];

      await connection.query(sql, jcValues);
      // the slot booking it was opened from now belongs to this job card
      if (slotBookingId) await linkSlotToJc(connection, slotBookingId, newJcNumber);

      // Insert EUT table data (emi_eut_table)
      if (eutTableRows && eutTableRows.length > 0) {
        const eutSql = `INSERT INTO emi_eut_table(
        jcNumber, eutName, eutQuantity, eutPartNumber, eutModelNumber, eutSerialNumber, eutUnitPowerRating, lastUpdatedBy)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

        for (let eutRow of eutTableRows) {
          const eutValues = [
            newJcNumber,
            eutRow.eutName || "",
            eutRow.eutQuantity || "",
            eutRow.eutPartNumber || "",
            eutRow.eutModelNumber || "",
            eutRow.eutSerialNumber || "",
            eutRow.eutUnitPowerRating || "",
            loggedInUser || "",
          ];
          await connection.query(eutSql, eutValues);
        }
      }

      // Insert Tests table data (emi_tests_table)
      if (testsTableRows && testsTableRows.length > 0) {
        const testsSql = `INSERT INTO emi_tests_table(
        jcNumber, testName, testStandard, testProfile, lastUpdatedBy)
        VALUES (?, ?, ?, ?, ?)`;

        for (let testRow of testsTableRows) {
          const testValues = [
            newJcNumber,
            testRow.testName || "",
            testRow.testStandard || "",
            testRow.testProfile || "",
            loggedInUser || "",
          ];
          await connection.query(testsSql, testValues);
        }
      }

      // Insert test details(emi_tests_details_table)
      if (testPerformedTableRows && testPerformedTableRows.length > 0) {
        const testsPerformedSql = `INSERT INTO emi_tests_details_table(
        jcNumber, testName, eutName, eutSerialNumber, testMachine, testStandard, slotDetails,  testStartDateTime, startTemp, startRh, testStartedBy, 
        testEndDateTime, testEndedBy, endTemp, endRh, testDuration, actualTestDuration, observationForm, observationFormStatus, observationFormData,  
        reportDeliveryStatus, reportNumber, reportPreparedBy, reportStatus,  lastUpdatedBy)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?)`;

        for (let testPerformedRow of testPerformedTableRows) {
          const formattedStartDateTime = testPerformedRow.testStartDateTime
            ? convertDateTime(testPerformedRow.testStartDateTime)
            : null;
          const formattedEndDateTime = testPerformedRow.testEndDateTime
            ? convertDateTime(testPerformedRow.testEndDateTime)
            : null;
          const formattedDuration =
            testPerformedRow.testDuration < 0
              ? 0
              : testPerformedRow.testDuration;

          const testPerformedValues = [
            newJcNumber,
            testPerformedRow.testName || "",
            testPerformedRow.eutName || "",
            testPerformedRow.eutSerialNumber || "",
            testPerformedRow.testMachine || "",
            testPerformedRow.testStandard || "",
            testPerformedRow.slotDetails || "",
            formattedStartDateTime || null,
            testPerformedRow.startTemp || "",
            testPerformedRow.startRh || "",
            testPerformedRow.testStartedBy || "",
            formattedEndDateTime || null,
            testPerformedRow.testEndedBy || "",
            testPerformedRow.endTemp || "",
            testPerformedRow.endRh || "",
            formattedDuration || "",
            testPerformedRow.actualTestDuration || "",
            testPerformedRow.observationForm || "",
            testPerformedRow.observationFormStatus || "",
            testPerformedRow.observationFormData || "",
            testPerformedRow.reportDeliveryStatus || "",
            testPerformedRow.reportNumber || "",
            testPerformedRow.reportPreparedBy || "",
            testPerformedRow.reportStatus || "",
            loggedInUser || "",
          ];
          await connection.query(testsPerformedSql, testPerformedValues);
        }
      }

      // Commit the transaction
      await connection.commit();

      const currentTimestampForJCCreation = new Date().toISOString(); // Get the current timestamp

      let message = `New TS2 ${newJcNumber} JC created by ${loggedInUser}`;
      // let usersToNotifyAboutJCCreation = [
      //   "Lab Manager(EMI)",
      //   "Test Engineer",
      //   "Administrator",
      // ];

      let usersToNotifyAboutJCCreation = [];

      for (let socketId in labbeeUsers) {
        const user = labbeeUsers[socketId];
        if (
          usersToNotifyEMIJCCreation.includes(user.role) &&
          user.name !== loggedInUser
        ) {
          io.to(socketId).emit("emi_jobcard_submit_notification", {
            message: message,
            sender: loggedInUser,
            receivedAt: currentTimestampForJCCreation,
          });

          if (!usersToNotifyAboutJCCreation.includes(user.role)) {
            usersToNotifyAboutJCCreation.push(user.role);
          }
        }
      }

      // Save a single notification with all roles combined
      await saveNotificationToDatabase(
        message,
        currentTimestampForJCCreation,
        usersToNotifyEMIJCCreation, // every configured role, not only the ones online now (the others see it in the bell later)
        loggedInUser,
      );

      return res.status(200).json({
        message: "Jobcard added successfully",
        jcNumber: newJcNumber,
        // srfNumber: newSrfNumber,
      });
    } catch (error) {
      if (!error.status) console.log(error);
      if (connection) await connection.rollback(); // Rollback transaction in case of error
      return res.status(error.status || 500).json({ message: error.status ? error.message : "Internal server error" });
    } finally {
      if (connection) await connection.release(); // Release the connection back to the pool
    }
  });

  //////////////////////////////////////////////////////////////////////////////////////////////////////////
  //API to delete EMI jobcard and all related data:

  app.delete("/api/EMIJobcard/:id", async (req, res) => {
    const { id } = req.params; // Retrieve job card ID from the URL
    try {
      await ts2User(req, { admin: true });
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }

    let connection;
    try {
      // Establish a connection
      connection = await db.promise().getConnection();

      // Start a transaction
      await connection.beginTransaction();

      // Fetch the jcNumber using the job card ID
      const [rows] = await connection.query(
        `SELECT jcNumber FROM emi_jobcards WHERE id = ?`,
        [id],
      );

      if (rows.length === 0) {
        await connection.rollback();
        return res.status(404).json({ message: "Job card not found" });
      }

      const jcNumber = rows[0].jcNumber;

      // Delete related data from child tables first (to avoid foreign key issues)
      // Delete test details
      await connection.query(
        `DELETE FROM emi_tests_details_table WHERE jcNumber = ?`,
        [jcNumber],
      );

      // Delete tests
      await connection.query(`DELETE FROM emi_tests_table WHERE jcNumber = ?`, [
        jcNumber,
      ]);

      // Delete EUT data
      await connection.query(`DELETE FROM emi_eut_table WHERE jcNumber = ?`, [
        jcNumber,
      ]);

      // Finally, delete the main job card
      await connection.query(`DELETE FROM emi_jobcards WHERE id = ?`, [id]);

      // Commit the transaction
      await connection.commit();

      return res.status(200).json({
        message: "Job-Card and all related data deleted successfully",
        jcNumber: jcNumber,
      });
    } catch (error) {
      console.error("Error deleting Job-Card:", error);
      if (connection) await connection.rollback(); // Rollback transaction in case of error
      return res.status(500).json({
        message: "Failed to delete Job-Card",
        error: error.message,
      });
    } finally {
      if (connection) await connection.release(); // Release the connection back to the pool
    }
  });

  //////////////////////////////////////////////////////////////////////////////////////////////////////////
  //API to edit and update the jobcard details:

  app.put("/api/EMIJobcard/:id", async (req, res) => {
    let me;
    try {
      me = await ts2User(req);
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }
    const loggedInUser = me.user.name;
    const loggedInUserDepartment = me.department;
    const loggedInUserRole = me.role;
    const {
      stepOneData = {},
      eutTableRows = [],
      testsTableRows = [],
      stepTwoData = {},
      testPerformedTableRows = [],
      stepThreeData = {},
    } = req.body;
    // ids of rows removed on screen (none sent = none removed)
    const deletedEutIds = Array.isArray(req.body.deletedEutIds) ? req.body.deletedEutIds : [];
    const deletedTestIds = Array.isArray(req.body.deletedTestIds) ? req.body.deletedTestIds : [];
    const deletedTestPerformedIds = Array.isArray(req.body.deletedTestPerformedIds) ? req.body.deletedTestPerformedIds : [];

    const { id } = req.params; // Retrieve job card ID from the URL

    const {
      companyName,
      companyAddress,
      customerName,
      customerEmail,
      customerPhone,
      projectName,
      reportType,
    } = stepOneData;
    const conformityData = buildConformityData(stepOneData);
    const {
      quoteNumber,
      poNumber,
      jcOpenDate,
      itemReceivedDate,
      typeOfRequest,
      sampleCondition,
      slotDuration,
    } = stepTwoData;
    const slotBookingId = cleanText(stepTwoData.slotBookingId);
    const rfqNumber = cleanText(stepTwoData.rfqNumber);
    const { observations, jcClosedDate, jcStatus } = stepThreeData;

    // Date formatting
    const formattedItemReceivedDate = itemReceivedDate
      ? dayjs(itemReceivedDate).format("YYYY-MM-DD")
      : null;
    const formattedOpenDate = jcOpenDate
      ? dayjs(jcOpenDate).format("YYYY-MM-DD")
      : null;
    const formattedCloseDate = jcClosedDate
      ? dayjs(jcClosedDate).format("YYYY-MM-DD")
      : null;

    let jcNumber;
    let connection;
    try {
      await ensureSlotLinkColumns();
      // Establish a connection
      connection = await db.promise().getConnection();

      // Start a transaction
      await connection.beginTransaction();

      // Fetch the existing job card details for audit trail
      const [existingRows] = await connection.query(
        `SELECT * FROM emi_jobcards WHERE id = ?`,
        [id],
      );

      if (existingRows.length === 0) {
        throw Object.assign(new Error("Job card not found"), { status: 404 });
      }

      const existingJC = existingRows[0];
      jcNumber = existingJC.jcNumber;

      // Prepare field changes for Main JC
      const mainJCFields = [
        {
          name: "quoteNumber",
          newVal: quoteNumber,
          oldVal: existingJC.quoteNumber,
        },
        { name: "poNumber", newVal: poNumber, oldVal: existingJC.poNumber },
        { name: "slotBookingId", newVal: slotBookingId, oldVal: existingJC.slotBookingId },
        { name: "rfqNumber", newVal: rfqNumber, oldVal: existingJC.rfqNumber },
        {
          name: "jcOpenDate",
          newVal: formattedOpenDate,
          oldVal: existingJC.jcOpenDate
            ? dayjs(existingJC.jcOpenDate).format("YYYY-MM-DD")
            : null,
          isDate: true,
        },
        {
          name: "itemReceivedDate",
          newVal: formattedItemReceivedDate,
          oldVal: existingJC.itemReceivedDate
            ? dayjs(existingJC.itemReceivedDate).format("YYYY-MM-DD")
            : null,
          isDate: true,
        },
        {
          name: "typeOfRequest",
          newVal: typeOfRequest,
          oldVal: existingJC.typeOfRequest,
        },
        {
          name: "sampleCondition",
          newVal: sampleCondition,
          oldVal: existingJC.sampleCondition,
        },
        {
          name: "slotDuration",
          newVal: slotDuration,
          oldVal: existingJC.slotDuration,
        },
        {
          name: "companyName",
          newVal: companyName,
          oldVal: existingJC.companyName,
        },
        {
          name: "companyAddress",
          newVal: companyAddress,
          oldVal: existingJC.companyAddress,
        },
        {
          name: "customerName",
          newVal: customerName,
          oldVal: existingJC.customerName,
        },
        {
          name: "customerEmail",
          newVal: customerEmail,
          oldVal: existingJC.customerEmail,
        },
        {
          name: "customerNumber",
          newVal: customerPhone,
          oldVal: existingJC.customerNumber,
        },
        {
          name: "projectName",
          newVal: projectName,
          oldVal: existingJC.projectName,
        },
        {
          name: "reportType",
          newVal: reportType,
          oldVal: existingJC.reportType,
        },
        {
          name: "conformityData",
          newVal: conformityData ? JSON.stringify(conformityData) : null,
          oldVal: existingJC.conformityData,
          isJson: true,
        },
        { name: "jcStatus", newVal: jcStatus, oldVal: existingJC.jcStatus },
        {
          name: "jcClosedDate",
          newVal: formattedCloseDate,
          oldVal: existingJC.jcClosedDate
            ? dayjs(existingJC.jcClosedDate).format("YYYY-MM-DD")
            : null,
          isDate: true,
        },
        {
          name: "observations",
          newVal: observations,
          oldVal: existingJC.observations,
        },
      ];

      // Check if any main JC field has actually changed
      let hasMainChanges = false;
      for (const field of mainJCFields) {
        let oldValue;
        let newValue;
        if (field.isDate) {
          oldValue = normalizeDateForComparison(field.oldVal);
          newValue = normalizeDateForComparison(field.newVal);
        } else if (field.isJson) {
          oldValue = normalizeJsonForComparison(field.oldVal);
          newValue = normalizeJsonForComparison(field.newVal);
        } else {
          oldValue = String(field.oldVal || "");
          newValue = String(field.newVal || "");
        }
        if (oldValue !== newValue) {
          hasMainChanges = true;
          break;
        }
      }

      const lastUpdatedByValue = hasMainChanges
        ? loggedInUser
        : existingJC.lastUpdatedBy || loggedInUser;

      // Update the main `emi_jobcards` table
      const updateJobCardSql = `
            UPDATE emi_jobcards 
            SET 
                quoteNumber = ?, 
                poNumber = ?, 
                jcOpenDate = ?, 
                itemReceivedDate = ?, 
                typeOfRequest = ?, 
                sampleCondition = ?, 
                slotDuration = ?, 
                companyName = ?, 
                companyAddress = ?,
                customerName = ?, 
                customerEmail = ?, 
                customerNumber = ?, 
                projectName = ?, 
                reportType = ?, 
                conformityData = ?,
                jcStatus = ?, 
                jcClosedDate = ?, 
                observations = ?, 
                lastUpdatedBy = ?,
                slotBookingId = ?,
                rfqNumber = ?
            WHERE id = ?`;

      const jobCardValues = [
        quoteNumber || "",
        poNumber || "",
        formattedOpenDate || null,
        formattedItemReceivedDate || null,
        typeOfRequest || "",
        sampleCondition || "",
        slotDuration || "",
        companyName || "",
        companyAddress || "",
        customerName || "",
        customerEmail || "",
        customerPhone || "",
        projectName || "",
        reportType || "",
        conformityData ? JSON.stringify(conformityData) : null,
        jcStatus || "",
        formattedCloseDate || null,
        observations || "",
        lastUpdatedByValue,
        slotBookingId || null,
        rfqNumber || null,
        id,
      ];

      // A changed slot booking ID: the new booking joins this job card (the old one is let go
      // if it was linked to it)
      if (slotBookingId !== cleanText(existingJC.slotBookingId)) {
        if (slotBookingId) await linkSlotToJc(connection, slotBookingId, jcNumber);
        if (existingJC.slotBookingId) {
          await connection.query(
            "UPDATE emi_slot_table SET jc_number = NULL WHERE booking_id = ? AND jc_number = ?",
            [existingJC.slotBookingId, jcNumber],
          );
        }
      }

      await connection.query(updateJobCardSql, jobCardValues);

      // Log Audit Trail for Main JC
      for (const field of mainJCFields) {
        let oldValue;
        let newValue;

        if (field.isDate) {
          oldValue = normalizeDateForComparison(field.oldVal);
          newValue = normalizeDateForComparison(field.newVal);
        } else if (field.isJson) {
          oldValue = normalizeJsonForComparison(field.oldVal);
          newValue = normalizeJsonForComparison(field.newVal);
        } else {
          oldValue = String(field.oldVal || "");
          newValue = String(field.newVal || "");
        }

        if (oldValue !== newValue) {
          const actionType =
            field.name === "jcStatus" ? "STATUS_CHANGE" : "UPDATE";
          await logAuditTrail(
            "emi_jobcards",
            id,
            jcNumber,
            field.name,
            actionType,
            field.oldVal,
            field.newVal,
            loggedInUser,
            loggedInUserRole,
            loggedInUserDepartment,
            req.ip
          );
        }
      }

      // Fetch ALL existing child table data for audit trail comparisons
      // This avoids making a DB call inside every loop iteration
      const [existingEutRows] = await connection.query(
        "SELECT * FROM emi_eut_table WHERE jcNumber = ?",
        [jcNumber],
      );
      const existingEutMap = new Map(
        existingEutRows.map((row) => [row.id, row]),
      );

      const [existingTestRows] = await connection.query(
        "SELECT * FROM emi_tests_table WHERE jcNumber = ?",
        [jcNumber],
      );
      const existingTestMap = new Map(
        existingTestRows.map((row) => [row.id, row]),
      );

      const [existingTestDetailsRows] = await connection.query(
        "SELECT * FROM emi_tests_details_table WHERE jcNumber = ?",
        [jcNumber],
      );
      const existingTestDetailsMap = new Map(
        existingTestDetailsRows.map((row) => [row.id, row]),
      );

      let childChangesDetected = false;
      // ids in screen order, to keep rows inserted between others in place
      const eutOrder = [];
      const testsOrder = [];
      const testDetailsOrder = [];

      // Handle the EUT table rows
      // Delete rows that are marked for deletion
      if (deletedEutIds.length > 0) {
        // Log deletions before deleting
        for (const deleteId of deletedEutIds) {
          const rowToDelete = existingEutMap.get(deleteId);
          if (rowToDelete) {
            await logAuditTrail(
              "emi_eut_table",
              deleteId,
              jcNumber,
              null, // No specific field for row deletion
              "DELETE",
              JSON.stringify(rowToDelete), // Store whole row as old value
              null,
              loggedInUser,
              loggedInUserRole,
              loggedInUserDepartment,
            );
          }
        }
        childChangesDetected = true;
        const deleteEutSql = `DELETE FROM emi_eut_table WHERE id IN (?) AND jcNumber = ?`;
        await connection.query(deleteEutSql, [deletedEutIds, jcNumber]);
      }

      for (let eutRow of eutTableRows) {
        if (eutRow.id) eutOrder.push(eutRow.id);
        if (eutRow.id) {
          // Update existing rows
          const existingRow = existingEutMap.get(eutRow.id);
          const eutFields = [
            {
              name: "eutName",
              newVal: eutRow.eutName,
              oldVal: existingRow?.eutName,
            },
            {
              name: "eutQuantity",
              newVal: eutRow.eutQuantity,
              oldVal: existingRow?.eutQuantity,
            },
            {
              name: "eutPartNumber",
              newVal: eutRow.eutPartNumber,
              oldVal: existingRow?.eutPartNumber,
            },
            {
              name: "eutModelNumber",
              newVal: eutRow.eutModelNumber,
              oldVal: existingRow?.eutModelNumber,
            },
            {
              name: "eutSerialNumber",
              newVal: eutRow.eutSerialNumber,
              oldVal: existingRow?.eutSerialNumber,
            },
            {
              name: "eutUnitPowerRating",
              newVal: eutRow.eutUnitPowerRating,
              oldVal: existingRow?.eutUnitPowerRating,
            },
          ];

          const eutChangedFields = [];
          for (const field of eutFields) {
            const oldValue = String(field.oldVal || "");
            const newValue = String(field.newVal || "");
            if (oldValue !== newValue) {
              eutChangedFields.push(field);
            }
          }

          const eutLastUpdatedBy =
            eutChangedFields.length > 0
              ? loggedInUser || ""
              : existingRow?.lastUpdatedBy || loggedInUser || "";

          const updateEutSql = `
                    UPDATE emi_eut_table 
                    SET eutName = ?, eutQuantity = ?, eutPartNumber = ?, eutModelNumber = ?, eutSerialNumber = ?,  eutUnitPowerRating = ?, lastUpdatedBy = ?
                    WHERE id = ? AND jcNumber = ?`;

          const eutValues = [
            eutRow.eutName || "",
            eutRow.eutQuantity || "",
            eutRow.eutPartNumber || "",
            eutRow.eutModelNumber || "",
            eutRow.eutSerialNumber || "",
            eutRow.eutUnitPowerRating || "",
            eutLastUpdatedBy,
            eutRow.id,
            jcNumber,
          ];

          await connection.query(updateEutSql, eutValues);

          // Audit Log for EUT Updates
          if (existingRow && eutChangedFields.length > 0) {
            childChangesDetected = true;
            for (const field of eutChangedFields) {
              await logAuditTrail(
                "emi_eut_table",
                eutRow.id,
                jcNumber,
                field.name,
                "UPDATE",
                field.oldVal,
                field.newVal,
                loggedInUser,
                loggedInUserRole,
                loggedInUserDepartment,
              );
            }
          }
        } else {
          // Insert new rows
          const insertEutSql = `
                    INSERT INTO emi_eut_table(jcNumber, eutName, eutQuantity, eutPartNumber, eutModelNumber, eutSerialNumber, eutUnitPowerRating, lastUpdatedBy)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

          const eutValues = [
            jcNumber,
            eutRow.eutName || "",
            eutRow.eutQuantity || "",
            eutRow.eutPartNumber || "",
            eutRow.eutModelNumber || "",
            eutRow.eutSerialNumber || "",
            eutRow.eutUnitPowerRating || "",
            loggedInUser || "",
          ];

          const [insertResult] = await connection.query(
            insertEutSql,
            eutValues,
          );
          eutOrder.push(insertResult.insertId);

          childChangesDetected = true;
        }
      }

      // Handle the Tests table rows
      // Delete rows that are marked for deletion
      if (deletedTestIds.length > 0) {
        // Log deletions
        for (const deleteId of deletedTestIds) {
          const rowToDelete = existingTestMap.get(deleteId);
          if (rowToDelete) {
            await logAuditTrail(
              "emi_tests_table",
              deleteId,
              jcNumber,
              null,
              "DELETE",
              JSON.stringify(rowToDelete),
              null,
              loggedInUser,
              loggedInUserRole,
              loggedInUserDepartment,
            );
          }
        }
        childChangesDetected = true;
        const deleteTestSql = `DELETE FROM emi_tests_table WHERE id IN (?) AND jcNumber = ?`;
        await connection.query(deleteTestSql, [deletedTestIds, jcNumber]);
      }

      for (let testRow of testsTableRows) {
        if (testRow.id) testsOrder.push(testRow.id);
        if (testRow.id) {
          // Update existing rows
          const existingRow = existingTestMap.get(testRow.id);
          const testFields = [
            {
              name: "testName",
              newVal: testRow.testName,
              oldVal: existingRow?.testName,
            },
            {
              name: "testStandard",
              newVal: testRow.testStandard,
              oldVal: existingRow?.testStandard,
            },
            {
              name: "testProfile",
              newVal: testRow.testProfile,
              oldVal: existingRow?.testProfile,
            },
          ];

          const testChangedFields = [];
          for (const field of testFields) {
            const oldValue = String(field.oldVal || "");
            const newValue = String(field.newVal || "");
            if (oldValue !== newValue) {
              testChangedFields.push(field);
            }
          }

          const testLastUpdatedBy =
            testChangedFields.length > 0
              ? loggedInUser || ""
              : existingRow?.lastUpdatedBy || loggedInUser || "";

          const updateTestsSql = `
                    UPDATE emi_tests_table 
                    SET testName = ?, testStandard = ?, testProfile = ?, lastUpdatedBy = ?
                    WHERE id = ? AND jcNumber = ?`;

          const testValues = [
            testRow.testName || "",
            testRow.testStandard || "",
            testRow.testProfile || "",
            testLastUpdatedBy,
            testRow.id,
            jcNumber,
          ];
          await connection.query(updateTestsSql, testValues);

          // Audit Log for Test Updates
          if (existingRow && testChangedFields.length > 0) {
            childChangesDetected = true;
            for (const field of testChangedFields) {
              await logAuditTrail(
                "emi_tests_table",
                testRow.id,
                jcNumber,
                field.name,
                "UPDATE",
                field.oldVal,
                field.newVal,
                loggedInUser,
                loggedInUserRole,
                loggedInUserDepartment,
              );
            }
          }
        } else {
          // Insert new rows
          const insertTestsSql = `
                    INSERT INTO emi_tests_table(jcNumber, testName, testStandard, testProfile, lastUpdatedBy)
                    VALUES (?, ?, ?, ?, ?)`;

          const testValues = [
            jcNumber,
            testRow.testName || "",
            testRow.testStandard || "",
            testRow.testProfile || "",
            loggedInUser || "",
          ];
          const [insertResult] = await connection.query(
            insertTestsSql,
            testValues,
          );
          testsOrder.push(insertResult.insertId);

          childChangesDetected = true;
        }
      }

      // Handle the Test Performed table rows
      // Delete rows that are marked for deletion
      if (deletedTestPerformedIds.length > 0) {
        // Log deletions
        for (const deleteId of deletedTestPerformedIds) {
          const rowToDelete = existingTestDetailsMap.get(deleteId);
          if (rowToDelete) {
            await logAuditTrail(
              "emi_tests_details_table",
              deleteId,
              jcNumber,
              null,
              "DELETE",
              JSON.stringify(rowToDelete),
              null,
              loggedInUser,
              loggedInUserRole,
              loggedInUserDepartment,
            );
          }
        }
        childChangesDetected = true;
        const deleteTestPerformedSql = `DELETE FROM emi_tests_details_table WHERE id IN (?) AND jcNumber = ?`;
        await connection.query(deleteTestPerformedSql, [
          deletedTestPerformedIds,
          jcNumber,
        ]);
      }

      for (let testPerformedRow of testPerformedTableRows) {
        if (testPerformedRow.id) testDetailsOrder.push(testPerformedRow.id);
        const formattedStartDateTime = testPerformedRow.testStartDateTime
          ? convertDateTime(testPerformedRow.testStartDateTime)
          : null;
        const formattedEndDateTime = testPerformedRow.testEndDateTime
          ? convertDateTime(testPerformedRow.testEndDateTime)
          : null;

        if (testPerformedRow.id) {
          // Update existing rows
          const existingRow = existingTestDetailsMap.get(testPerformedRow.id);
          const testDetailsFields = [
            {
              name: "testName",
              newVal: testPerformedRow.testName,
              oldVal: existingRow?.testName,
            },
            {
              name: "eutName",
              newVal: testPerformedRow.eutName,
              oldVal: existingRow?.eutName,
            },
            {
              name: "eutSerialNumber",
              newVal: testPerformedRow.eutSerialNumber,
              oldVal: existingRow?.eutSerialNumber,
            },
            {
              name: "testMachine",
              newVal: testPerformedRow.testMachine,
              oldVal: existingRow?.testMachine,
            },
            {
              name: "testStandard",
              newVal: testPerformedRow.testStandard,
              oldVal: existingRow?.testStandard,
            },
            {
              name: "slotDetails",
              newVal: testPerformedRow.slotDetails,
              oldVal: existingRow?.slotDetails,
            },
            {
              name: "testStartDateTime",
              newVal: formattedStartDateTime,
              oldVal: existingRow?.testStartDateTime
                ? convertDateTime(existingRow.testStartDateTime)
                : null,
              isDate: true,
            },
            {
              name: "startTemp",
              newVal: testPerformedRow.startTemp,
              oldVal: existingRow?.startTemp,
            },
            {
              name: "startRh",
              newVal: testPerformedRow.startRh,
              oldVal: existingRow?.startRh,
            },
            {
              name: "testStartedBy",
              newVal: testPerformedRow.testStartedBy,
              oldVal: existingRow?.testStartedBy,
            },
            {
              name: "testEndDateTime",
              newVal: formattedEndDateTime,
              oldVal: existingRow?.testEndDateTime
                ? convertDateTime(existingRow.testEndDateTime)
                : null,
              isDate: true,
            },
            {
              name: "testEndedBy",
              newVal: testPerformedRow.testEndedBy,
              oldVal: existingRow?.testEndedBy,
            },
            {
              name: "endTemp",
              newVal: testPerformedRow.endTemp,
              oldVal: existingRow?.endTemp,
            },
            {
              name: "endRh",
              newVal: testPerformedRow.endRh,
              oldVal: existingRow?.endRh,
            },
            {
              name: "testDuration",
              newVal: testPerformedRow.testDuration,
              oldVal: existingRow?.testDuration,
            },
            {
              name: "actualTestDuration",
              newVal: testPerformedRow.actualTestDuration,
              oldVal: existingRow?.actualTestDuration,
            },
            {
              name: "observationForm",
              newVal: testPerformedRow.observationForm,
              oldVal: existingRow?.observationForm,
            },
            {
              name: "observationFormStatus",
              newVal: testPerformedRow.observationFormStatus,
              oldVal: existingRow?.observationFormStatus,
            },
            {
              name: "observationFormData",
              newVal: testPerformedRow.observationFormData,
              oldVal: existingRow?.observationFormData,
            },
            {
              name: "reportDeliveryStatus",
              newVal: testPerformedRow.reportDeliveryStatus,
              oldVal: existingRow?.reportDeliveryStatus,
            },
            {
              name: "reportNumber",
              newVal: testPerformedRow.reportNumber,
              oldVal: existingRow?.reportNumber,
            },
            {
              name: "reportPreparedBy",
              newVal: testPerformedRow.reportPreparedBy,
              oldVal: existingRow?.reportPreparedBy,
            },
            {
              name: "reportStatus",
              newVal: testPerformedRow.reportStatus,
              oldVal: existingRow?.reportStatus,
            },
          ];

          const testDetailsChangedFields = [];
          for (const field of testDetailsFields) {
            const oldValue = String(field.oldVal || "");
            const newValue = String(field.newVal || "");
            if (oldValue !== newValue) {
              testDetailsChangedFields.push(field);
            }
          }

          const testDetailsLastUpdatedBy =
            testDetailsChangedFields.length > 0
              ? loggedInUser || ""
              : existingRow?.lastUpdatedBy || loggedInUser || "";

          const updateTestPerformedSql = `
                    UPDATE emi_tests_details_table 
                    SET testName = ?, eutName = ?, eutSerialNumber = ?, testMachine = ?, testStandard = ?,  slotDetails = ?,
                        testStartDateTime = ?, startTemp = ?, startRh = ?, testStartedBy = ?, 
                        testEndDateTime = ?, testEndedBy = ?, endTemp = ?, endRh = ?, testDuration = ?, 
                        actualTestDuration = ?,  observationForm = ?, observationFormStatus = ?, observationFormData = ?, 
                        reportDeliveryStatus = ?, reportNumber = ?, reportPreparedBy = ?, reportStatus = ?,  lastUpdatedBy = ?
                    WHERE id = ? AND jcNumber = ?`;

          const testPerformedValues = [
            testPerformedRow.testName || "",
            testPerformedRow.eutName || "",
            testPerformedRow.eutSerialNumber || "",
            testPerformedRow.testMachine || "",
            testPerformedRow.testStandard || "",
            testPerformedRow.slotDetails || "",
            formattedStartDateTime || null,
            testPerformedRow.startTemp || "",
            testPerformedRow.startRh || "",
            testPerformedRow.testStartedBy || "",
            formattedEndDateTime || null,
            testPerformedRow.testEndedBy || "",
            testPerformedRow.endTemp || "",
            testPerformedRow.endRh || "",
            testPerformedRow.testDuration || "",
            testPerformedRow.actualTestDuration || "",
            testPerformedRow.observationForm || "",
            testPerformedRow.observationFormStatus || "",
            testPerformedRow.observationFormData || "",
            testPerformedRow.reportDeliveryStatus || "",
            testPerformedRow.reportNumber || "",
            testPerformedRow.reportPreparedBy || "",
            testPerformedRow.reportStatus || "",

            testDetailsLastUpdatedBy,
            testPerformedRow.id,
            jcNumber,
          ];

          await connection.query(updateTestPerformedSql, testPerformedValues);

          // Audit Log for Test Details Updates
          if (existingRow && testDetailsChangedFields.length > 0) {
            childChangesDetected = true;
            for (const field of testDetailsChangedFields) {
              await logAuditTrail(
                "emi_tests_details_table",
                testPerformedRow.id,
                jcNumber,
                field.name,
                "UPDATE",
                field.oldVal,
                field.newVal,
                loggedInUser,
                loggedInUserRole,
                loggedInUserDepartment,
              );
            }
          }
        } else {
          // Insert new rows
          const insertTestPerformedSql = `
                    INSERT INTO emi_tests_details_table(
                      jcNumber, testName, eutName, eutSerialNumber, testMachine, testStandard,  slotDetails, testStartDateTime, startTemp, 
                      startRh, testStartedBy, testEndDateTime, testEndedBy, endTemp, endRh, testDuration, actualTestDuration, observationForm, observationFormStatus, observationFormData, 
                      reportDeliveryStatus, reportNumber, reportPreparedBy, reportStatus,  lastUpdatedBy)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?)`;

          const testPerformedValues = [
            jcNumber,
            testPerformedRow.testName || "",
            testPerformedRow.eutName || "",
            testPerformedRow.eutSerialNumber || "",
            testPerformedRow.testMachine || "",
            testPerformedRow.testStandard || "",
            testPerformedRow.slotDetails || "",
            formattedStartDateTime || null,
            testPerformedRow.startTemp || "",
            testPerformedRow.startRh || "",
            testPerformedRow.testStartedBy || "",
            formattedEndDateTime || null,
            testPerformedRow.testEndedBy || "",
            testPerformedRow.endTemp || "",
            testPerformedRow.endRh || "",
            testPerformedRow.testDuration || "",
            testPerformedRow.actualTestDuration || "",
            testPerformedRow.observationForm || "",
            testPerformedRow.observationFormStatus || "",
            testPerformedRow.observationFormData || "",
            testPerformedRow.reportDeliveryStatus || "",
            testPerformedRow.reportNumber || "",
            testPerformedRow.reportPreparedBy || "",
            testPerformedRow.reportStatus || "",

            loggedInUser || "",
          ];

          const [insertResult] = await connection.query(
            insertTestPerformedSql,
            testPerformedValues,
          );
          testDetailsOrder.push(insertResult.insertId);

          childChangesDetected = true;
        }
      }

      await setRowOrder(connection, "emi_eut_table", eutOrder);
      await setRowOrder(connection, "emi_tests_table", testsOrder);
      await setRowOrder(connection, "emi_tests_details_table", testDetailsOrder);

      if (childChangesDetected && !hasMainChanges) {
        await updateParentEMIJobCardLastModified(
          jcNumber,
          loggedInUser,
          connection,
        );
      }

      // Commit the transaction
      await connection.commit();
      return res.status(200).json({ message: "Jobcard updated successfully", jcNumber });
    } catch (error) {
      if (!error.status) console.log(error);
      if (connection) await connection.rollback(); // Rollback transaction in case of error
      return res.status(error.status || 500).json({ message: error.status ? error.message : "Internal server error" });
    } finally {
      if (connection) await connection.release(); // Release the connection back to the pool
    }
  });

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  // To fetch the last saved jcnumber  from the table jobcards data table:
  // The last TS2 JC number of this month, as the create below numbers them
  // ("2026-2027/11-004"), or "<this month>-000" when there is none yet
  app.get("/api/getLatestEMIJCNumber", (req, res) => {
    const { currentYear, currentMonth } = getCurrentYearAndMonth();
    const finYear =
      currentMonth > 3
        ? `${currentYear}-${currentYear + 1}/${currentMonth}`
        : `${currentYear - 1}-${currentYear}/${currentMonth}`;
    db.query(
      "SELECT jcNumber FROM emi_jobcards WHERE jcNumber LIKE ? ORDER BY jcNumber DESC LIMIT 1",
      [`${finYear}-%`],
      (error, result) => {
        if (error) {
          console.error("Error fetching the latest TS2 JC number:", error);
          return res.status(500).json({ message: "Could not read the latest JC number" });
        }
        res.send(result.length ? result : [{ jcNumber: `${finYear}-000` }]);
      },
    );
  });

  /////////////////////////////////////////////////////////////////////////////////////////////////////////////

  // One single end point to "GET" all details based on jcNumber used for editing
  app.get("/api/emi_jobcard/:id", (req, res) => {
    const id = req.params.id;
    let output = {};
    let sqlQuery = `SELECT * FROM emi_jobcards WHERE id = ?`;
    db.query(sqlQuery, [id], (error, result) => {
      if (error) return res.status(500).json({ error });

      // Check if the jobcard exists
      if (result.length === 0) {
        return res.status(404).json({ error: "EMI Jobcard not found" });
      }

      output["emiPrimaryJCData"] = result[0];
      const jcNumber = result[0].jcNumber;

      // Fetch data from emi_eut_table table
      sqlQuery = `SELECT * FROM emi_eut_table WHERE jcNumber = ? ${ROW_ORDER}`;
      db.query(sqlQuery, [jcNumber], (error, result) => {
        if (error) return res.status(500).json({ error });
        output["emiEutData"] = result;

        // Fetch data from emi_tests_table table
        sqlQuery = `SELECT * FROM emi_tests_table WHERE jcNumber = ? ${ROW_ORDER}`;
        db.query(sqlQuery, [jcNumber], (error, result) => {
          if (error) return res.status(500).json({ error });
          output["emiTestsData"] = result;

          // Fetch data from emi_tests_details_table table
          sqlQuery = `SELECT * FROM emi_tests_details_table WHERE jcNumber = ? ${ROW_ORDER}`;
          db.query(sqlQuery, [jcNumber], (error, result) => {
            if (error) return res.status(500).json({ error });
            output["emiTestsDetailsData"] = result;

            // Fetch data from attachments table
            // sqlQuery = "SELECT * FROM attachments WHERE jcNumber = ?";
            // db.query(sqlQuery, [jcNumber], (error, result) => {
            //   if (error) return res.status(500).json({ error });
            //   output["attachments"] = result;

            // Send the combined output
            res.send(output);
            // });
          });
        });
      });
    });
  });

  /////////////////////////////////////////////////////////////////////////////////////////////////////////////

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

  // API to fetch the primary data of Testing JC's:
  app.get("/api/getPrimaryJCDataOfTS2", (req, res) => {
    const { year, month } = req.query;

    // Convert month name to month number
    const monthNumber = monthNames.indexOf(month) + 1;

    if (monthNumber === 0 || !year) {
      return res.status(400).json({ error: "Invalid year or month format" });
    }

    const getJCColumns = `
                            SELECT 
                                id, jcNumber, DATE_FORMAT(jcOpenDate, '%d-%m-%Y') as jcOpenDate, companyName, jcStatus, DATE_FORMAT(jcClosedDate, '%d-%m-%Y') as jcClosedDate, lastUpdatedBy
                            FROM 
                                emi_jobcards
                            WHERE 
                                MONTH(jcOpenDate) = ? AND YEAR(jcOpenDate) = ?
                            `;

    db.query(getJCColumns, [monthNumber, year], (error, result) => {
      if (error) {
        return res.status(500).json({
          error: "An error occurred while fetching TS2 JC table data",
        });
      }
      res.send(result);
    });
  });

  /////////////////////////////////////////////////////////////////////////////////////////////////////////////
  // To get the month-year of the Job-card
  app.get("/api/getTS2JCYearMonth", (req, res) => {
    const sqlQuery = `
        SELECT 
            DISTINCT DATE_FORMAT(jcOpenDate, '%b') AS month,
            DATE_FORMAT(jcOpenDate, '%Y') AS year,
            MONTH(jcOpenDate) AS monthNumber
        FROM emi_jobcards
        ORDER BY year ASC, monthNumber ASC`;

    db.query(sqlQuery, (error, result) => {
      if (error) {
        return res.status(500).json({
          error: "An error occurred while fetching JC Month Year data",
        });
      }

      const formattedData = result.map((row) => ({
        month: row.month,
        year: row.year,
      }));
      res.json(formattedData);
    });
  });

  // Get all available years for TS2/EMI JC date options (similar to quotations)
  app.get("/api/getTS2JCDateOptions", (req, res) => {
    const sqlQuery = `
        SELECT DISTINCT YEAR(jcOpenDate) AS year
        FROM emi_jobcards
        WHERE jcOpenDate IS NOT NULL
        ORDER BY year DESC`;

    db.query(sqlQuery, (error, result) => {
      if (error) {
        return res.status(500).json({
          error: "An error occurred while fetching TS2 JC years data",
        });
      }

      const years = result.map((row) => row.year);
      res.json({ years });
    });
  });

  // Get available months for a specific year for TS2/EMI JCs (similar to quotations)
  app.get("/api/getAvailableTS2JCMonthsForYear", (req, res) => {
    const { year } = req.query;

    if (!year) {
      return res.status(400).json({ error: "Year parameter is required" });
    }

    const sqlQuery = `
        SELECT 
            DISTINCT MONTH(jcOpenDate) AS value,
            DATE_FORMAT(jcOpenDate, '%M') AS label,
            MONTH(jcOpenDate) AS monthNumber
        FROM emi_jobcards
        WHERE YEAR(jcOpenDate) = ? AND jcOpenDate IS NOT NULL
        ORDER BY monthNumber DESC`;

    db.query(sqlQuery, [year], (error, result) => {
      if (error) {
        return res.status(500).json({
          error: "An error occurred while fetching TS2 JC months data",
        });
      }

      const months = result.map((row) => ({
        value: row.value,
        label: row.label,
      }));
      res.json(months);
    });
  });

  /////////////////////////////////////////////////////////////////////////////////////////////////////////////

  // Get the JC's between two date ranges:
  app.get("/api/getPrimaryTS2JCDataBwTwoDates", (req, res) => {
    const { selectedJCDateRange } = req.query;

    if (!selectedJCDateRange || typeof selectedJCDateRange !== "string") {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const [fromDate, toDate] = selectedJCDateRange.split(" - ");

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const getJCColumns = `
    SELECT id, jcNumber, DATE_FORMAT(jcOpenDate, '%d-%m-%Y') as jcOpenDate, companyName, jcStatus, lastUpdatedBy 
    FROM emi_jobcards
    WHERE jcOpenDate BETWEEN ? AND ?
`;

    db.query(getJCColumns, [fromDate, toDate], (error, result) => {
      if (error) {
        return res
          .status(500)
          .json({ error: "An error occurred while fetching JC table data" });
      }
      res.send(result);
    });
  });

  /////////////////////////////////////////////////////////////////////////////////
  //API to fetch the latest EMI slot booking ID:
  app.get("/api/getLatestEMISlotBookingID", (req, res) => {
    const query =
      "SELECT booking_id FROM emi_slot_table ORDER BY booking_id DESC LIMIT 1";
    db.query(query, (error, result) => {
      if (error) {
        return res.status(500).json({ error: "Database error" });
      }
      if (result.length === 0) {
        const currentDate = moment().format("YYYYMMDD");
        const firstBookingId = `BEA_TS2_${currentDate}000`;
        return res.json([{ booking_id: firstBookingId }]);
      }
      res.send(result);
    });
  });

  //API to book a new slot for EMI-EMC chamber:
  app.post("/api/bookNewEMISlot", async (req, res) => {
    let me;
    try {
      me = await ts2SlotUser(req);
      await ensureSlotLinkColumns();
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }
    const { formData = {} } = req.body;
    // owner / supporting staff suggested for the job card (the usual rules apply when it is saved)
    const owner = cleanText(formData.jc_owner);
    const support = cleanNames(formData.jc_support_staff).filter((n) => n !== owner);

    const sql = `INSERT INTO emi_slot_table(booking_id, company_name, customer_name, customer_email, customer_phone, slot_type, test_type, test_name, custom_test_name, test_standard, custom_standard, chamber_allotted, slot_start_datetime, slot_end_datetime, slot_duration, remarks, slot_booked_by, lastUpdatedBy, jc_owner, jc_support_staff)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    // const formattedSlotStartDateTime = moment(
    //   formData.slot_start_datetime
    // ).format("YYYY-MM-DD HH:mm");
    // const formattedSlotEndDateTime = moment(formData.slot_end_datetime).format(
    //   "YYYY-MM-DD HH:mm"
    // );

    const values = [
      formData.booking_id,
      formData.company_name,
      formData.customer_name,
      formData.customer_email,
      formData.customer_phone,
      formData.slot_type,
      formData.test_type,
      formData.test_name,
      formData.custom_test_name,
      formData.test_standard,
      formData.custom_standard,
      formData.chamber_allotted,
      // formattedSlotStartDateTime,
      // formattedSlotEndDateTime,
      formData.slot_start_datetime, // Already formatted in frontend
      formData.slot_end_datetime, // Already formatted in frontend
      formData.slot_duration,
      formData.remarks,
      me.user.name,
      me.user.name,
      owner || null,
      support.join(",") || null,
    ];

    db.query(sql, values, (error, result) => {
      if (error) {
        return res.status(500).json({
          error:
            "An error occurred while booking a new slot for EMI-EMC chamber",
        });
      } else {
        return res.status(200).json({
          message: "Slot Booked Successfully",
        });
      }
    });
  });

  //API to update the slot for EMI-EMC:
  app.post("/api/updateEMISlot/:booking_id", async (req, res) => {
    let me;
    try {
      me = await ts2SlotUser(req);
      await ensureSlotLinkColumns();
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }
    const { booking_id } = req.params;
    const { formData = {} } = req.body;
    const owner = cleanText(formData.jc_owner);
    const support = cleanNames(formData.jc_support_staff).filter((n) => n !== owner);

    // the booked-by name stays; once the booking has a job card, its owner is kept on the job card
    const sql = `UPDATE emi_slot_table SET company_name = ?, customer_name = ?, customer_email = ?, customer_phone = ?,
                slot_type = ?, test_type = ?, test_name = ?, custom_test_name = ?,
                test_standard = ?, custom_standard = ?, chamber_allotted = ?, slot_start_datetime = ?, slot_end_datetime = ?, slot_duration = ?, remarks = ?, 
                slot_booked_by = COALESCE(NULLIF(slot_booked_by, ''), ?), lastUpdatedBy = ?,
                jc_owner = IF(jc_number IS NULL OR jc_number = '', ?, jc_owner),
                jc_support_staff = IF(jc_number IS NULL OR jc_number = '', ?, jc_support_staff)
                WHERE booking_id = ?`;

    // const formattedSlotStartDateTime = moment(
    //   formData.slot_start_datetime
    // ).format("YYYY-MM-DD HH:mm");
    // const formattedSlotEndDateTime = moment(formData.slot_end_datetime).format(
    //   "YYYY-MM-DD HH:mm"
    // );

    const values = [
      formData.company_name,
      formData.customer_name,
      formData.customer_email,
      formData.customer_phone,
      formData.slot_type,
      formData.test_type,
      formData.test_name,
      formData.custom_test_name,
      formData.test_standard,
      formData.custom_standard,
      formData.chamber_allotted,
      // formattedSlotStartDateTime,
      // formattedSlotEndDateTime,

      formData.slot_start_datetime, // Already formatted in frontend
      formData.slot_end_datetime, // Already formatted in frontend
      formData.slot_duration,
      formData.remarks,
      me.user.name,
      me.user.name,
      owner || null,
      support.join(",") || null,
      booking_id,
    ];

    db.query(sql, values, (error, result) => {
      if (error) {
        console.error("Database error:", error);
        return res.status(500).json({
          error: "An error occurred while updating the slot for EMI-EMC",
        });
      } else {
        return res.status(200).json({
          message: "Slot Updated Successfully",
        });
      }
    });
  });

  // API to delete the EMI slot:
  app.delete("/api/deleteEMISlot/:booking_id", async (req, res) => {
    try {
      await ts2SlotUser(req);
    } catch (err) {
      return res.status(err.status || 500).json({ message: err.message });
    }
    const { booking_id } = req.params;

    const sql = "DELETE FROM emi_slot_table WHERE booking_id = ?";

    db.query(sql, [booking_id], (error, result) => {
      if (error) {
        console.error("Error deleting EMI slot:", error);
        return res.status(500).json({
          error: "An error occurred while deleting the EMI slot",
        });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          error: "Booking not found",
        });
      }

      return res.status(200).json({
        message: "Slot deleted successfully",
      });
    });
  });

  //API to get the EMI slot bookings:
  // A booking with its job card (owner, status) when it has one
  const SLOT_WITH_JC = `SELECT s.*, j.id AS jc_id, j.jcIncharge AS jc_incharge, j.jcSupportStaff AS jc_incharge_support, j.jcStatus AS jc_status
    FROM emi_slot_table s LEFT JOIN emi_jobcards j ON j.jcNumber = s.jc_number AND s.jc_number <> ''`;
  const slotWithJc = async (sql, params) => {
    try {
      await ensureSlotLinkColumns();
    } catch (err) {
      // listed without the job card columns below
    }
    return slotLinkReady ? sql.replace("SELECT * FROM emi_slot_table", SLOT_WITH_JC).replace("WHERE booking_id", "WHERE s.booking_id") : sql;
  };

  app.get("/api/getEMISlotBookings", async (req, res) => {
    const query = await slotWithJc("SELECT * FROM emi_slot_table");
    db.query(query, (error, result) => {
      if (error) {
        return res.status(500).json({ error: "Database error" });
      }
      res.send(result);
    });
  });

  //API to edit or update the selected booking id:
  app.get("/api/getEMISlotData/:booking_id", async (req, res) => {
    const { booking_id } = req.params;
    const query = await slotWithJc("SELECT * FROM emi_slot_table WHERE booking_id = ?");
    db.query(query, [booking_id], (error, result) => {
      if (error) {
        return res.status(500).json({ error: "Database error" });
      }
      res.send(result);
    });
  });

  // What the slot booking page needs to link bookings to job cards: whether this user can make
  // TS2 job cards, and the job cards a booking can join (open ones first, newest first)
  app.get("/api/emi-slot/jc-options", async (req, res) => {
    try {
      const me = await ts2SlotUser(req);
      const [jobcards] = await db.promise().query(
        `SELECT id, jcNumber, companyName, jcStatus, jcIncharge, jcOpenDate FROM emi_jobcards
          ORDER BY (jcStatus IN ('Close', 'Closed')), id DESC LIMIT 3000`,
      );
      res.json({ canCreateJc: canMakeTs2Jc(me), jobcards });
    } catch (err) {
      res.status(err.status || 500).json({ message: err.status ? err.message : "Could not load the job cards" });
    }
  });

  // PUT { jcNumber }: the booking joins that job card, leaving the one it was in ("" = only let it
  // go). A job card with no slot booking ID gets this one.
  app.put("/api/emi-slot/:booking_id/jc", async (req, res) => {
    let connection;
    try {
      const me = await ts2SlotUser(req);
      if (!canMakeTs2Jc(me)) throw Object.assign(new Error("You don't have access to TS2 job cards"), { status: 403 });
      await ensureSlotLinkColumns();
      const bookingId = cleanText(req.params.booking_id);
      const jcNumber = cleanText(req.body?.jcNumber);
      connection = await db.promise().getConnection();
      await connection.beginTransaction();
      const [slots] = await connection.query("SELECT jc_number FROM emi_slot_table WHERE booking_id = ? FOR UPDATE", [bookingId]);
      if (!slots.length) throw Object.assign(new Error(`Slot booking ${bookingId} not found`), { status: 404 });
      const was = slots[0].jc_number || "";
      // the job card the booking leaves no longer shows it as its slot booking ID
      const letGo = async () => {
        const [jcs] = await connection.query("SELECT id FROM emi_jobcards WHERE jcNumber = ? AND slotBookingId = ?", [was, bookingId]);
        if (jcs.length) {
          await connection.query("UPDATE emi_jobcards SET slotBookingId = NULL WHERE id = ?", [jcs[0].id]);
          await logAuditTrail("emi_jobcards", jcs[0].id, was, "slotBookingId", "UPDATE", bookingId, "", me.user.name, me.role, me.department, req.ip);
        }
      };
      if (jcNumber) {
        const [jcs] = await connection.query("SELECT id, slotBookingId FROM emi_jobcards WHERE jcNumber = ?", [jcNumber]);
        if (!jcs.length) throw Object.assign(new Error(`Job card ${jcNumber} not found`), { status: 404 });
        if (was && was !== jcNumber) await letGo();
        await connection.query("UPDATE emi_slot_table SET jc_number = ?, lastUpdatedBy = ? WHERE booking_id = ?", [jcNumber, me.user.name, bookingId]);
        if (!jcs[0].slotBookingId) {
          await connection.query("UPDATE emi_jobcards SET slotBookingId = ? WHERE id = ?", [bookingId, jcs[0].id]);
          await logAuditTrail("emi_jobcards", jcs[0].id, jcNumber, "slotBookingId", "UPDATE", "", bookingId, me.user.name, me.role, me.department, req.ip);
        }
      } else if (was) {
        await connection.query("UPDATE emi_slot_table SET jc_number = NULL, lastUpdatedBy = ? WHERE booking_id = ?", [me.user.name, bookingId]);
        await letGo();
      }
      await connection.commit();
      res.json({ bookingId, jcNumber: jcNumber || null });
    } catch (err) {
      if (connection) await connection.rollback().catch(() => {});
      if (!err.status) console.error("Slot booking link error:", err);
      res.status(err.status || 500).json({ message: err.status ? err.message : "Could not link the booking" });
    } finally {
      if (connection) connection.release();
    }
  });

  // RFQ numbers to suggest on a TS2 job card (the company's first); none when the RFQ register
  // is not there
  app.get("/api/emi-jc/rfq-suggestions", async (req, res) => {
    try {
      await ts2User(req);
      const company = cleanText(req.query.company, 500);
      const [rows] = await db.promise().query(
        `SELECT rfq_number AS rfqNumber, company_name AS companyName, created_at AS createdAt FROM feasibility_requests
          WHERE rfq_number IS NOT NULL AND rfq_number <> ''
          ORDER BY (company_name = ?) DESC, id DESC LIMIT 100`,
        [company],
      );
      res.json(rows);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ message: err.message });
      res.json([]); // no RFQ register: the number is typed in
    }
  });

  ////////////////////////////////////////////////////////
  //EMI Chambers calibrations APIs:

  //API to add chambers or equipments data for EMI calibration in bulk:
  app.post("/api/addEMIEquipmentsWithExcel", (req, res) => {
    const { emiCalibrationsData } = req.body;

    const sql = `INSERT INTO emi_calibrations_table (
    equipment_name, manufacturer, model_number, equipment_serial_number, uid_number, calibration_date, calibration_due_date, calibration_done_by, equipment_status,remarks, last_updated_by) VALUES ?`;

    const values = emiCalibrationsData.map((item) => [
      item.equipment_name,
      item.manufacturer,
      item.model_number,
      item.equipment_serial_number,
      item.uid_number,
      item.calibration_date,
      item.calibration_due_date,
      item.calibration_done_by,
      item.equipment_status,
      item.remarks,
      item.last_updated_by,
    ]);

    db.query(sql, [values], (error, result) => {
      if (error) {
        console.error("Error while inserting EMI Calibrations data:", error);
        return res.status(500).json({ error: "Database error" });
      }
      res
        .status(200)
        .json({ message: "EMI Calibration Excel Data inserted successfully" });
    });
  });

  //API to add a single emi equipment for emi_calibrations_table:
  app.post("/api/addEMIEquipment", (req, res) => {
    const { formData } = req.body;

    const values = [
      formData.equipment_name,
      formData.manufacturer,
      formData.model_number,
      formData.equipment_serial_number,
      formData.uid_number,
      formData.calibration_date,
      formData.calibration_due_date,
      formData.calibration_done_by,
      formData.equipment_status,
      formData.remarks,
      formData.last_updated_by,
    ];

    const sql = `INSERT INTO emi_calibrations_table (equipment_name, manufacturer, model_number, equipment_serial_number, uid_number, calibration_date, calibration_due_date, calibration_done_by, equipment_status, remarks, last_updated_by) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    db.query(sql, values, (error, result) => {
      if (error) {
        console.error("Error while inserting data:", error);
        return res.status(500).json({ error: "Database error" });
      }
      res
        .status(200)
        .json({ message: "EMI Calibration Data inserted successfully" });
    });
  });

  //API to get emi_calibrations_table data:

  // Updated API with auto-calculated calibration status
  app.get("/api/getAllEMIEquipmentsData", (req, res) => {
    const { month, dateFrom, dateTo, limit = 1000 } = req.query;

    // Enhanced query with calculated calibration status and additional useful fields
    let sqlQuery = `
    SELECT 
      id,
      equipment_name,
      manufacturer,
      model_number,
      equipment_serial_number,
      uid_number,
      calibration_date,
      calibration_due_date,
      calibration_done_by,
      equipment_status,
      remarks,
      last_updated_by,
      calibration_certificate_name,
      calibration_certificate_path,
      -- Auto-calculated calibration status based on due date
      CASE 
        WHEN calibration_due_date < CURDATE() THEN 'Expired'
        WHEN calibration_due_date >= CURDATE() THEN 'Up to Date'
        ELSE 'Unknown'
      END AS calibration_status,
      -- Days until due (negative means overdue)
      DATEDIFF(calibration_due_date, CURDATE()) AS days_until_due,
      -- Categorize urgency
      CASE 
        WHEN calibration_due_date < CURDATE() THEN 'Overdue'
        WHEN DATEDIFF(calibration_due_date, CURDATE()) <= 30 THEN 'Due Soon'
        WHEN DATEDIFF(calibration_due_date, CURDATE()) <= 60 THEN 'Due This Month'
        ELSE 'Good'
      END AS urgency_status,
      -- Calculate how long since last calibration
      DATEDIFF(CURDATE(), calibration_date) AS days_since_calibration
    FROM emi_calibrations_table 
    WHERE 1=1
  `;

    const queryParams = [];

    // Date filtering logic
    if (dateFrom && dateTo) {
      queryParams.push(dateFrom, dateTo);
      sqlQuery += " AND calibration_date >= ? AND calibration_date <= ?";
    } else {
      if (month) {
        queryParams.push(month);
        sqlQuery += " AND MONTH(calibration_date) = ?";
      }
    }

    // Order by calibration due date (most urgent first), then by calibration date
    sqlQuery +=
      " ORDER BY calibration_due_date ASC, calibration_date DESC, id DESC";

    // Add limit
    if (limit) {
      queryParams.push(parseInt(limit));
      sqlQuery += " LIMIT ?";
    }

    db.query(sqlQuery, queryParams, (error, result) => {
      if (error) {
        console.error("Error while fetching EMI Calibration data:", error);
        return res.status(500).json({
          error: "Failed to fetch EMI calibration data",
          details: error.message,
        });
      } else {
        // Calculate summary statistics from the results
        const summary = {
          total_count: result.length,
          expired_count: result.filter(
            (item) => item.calibration_status === "Expired",
          ).length,
          up_to_date_count: result.filter(
            (item) => item.calibration_status === "Up to Date",
          ).length,
          due_soon_count: result.filter(
            (item) => item.days_until_due > 0 && item.days_until_due <= 30,
          ).length,
          overdue_count: result.filter(
            (item) => item.urgency_status === "Overdue",
          ).length,
          active_equipment: result.filter(
            (item) => item.equipment_status === "Active",
          ).length,
          inactive_equipment: result.filter(
            (item) => item.equipment_status === "Inactive",
          ).length,
        };

        // res.status(200).json(result);

        res.status(200).json({
          equipments: result,
          summary: summary,
        });
      }
    });
  });

  //API to fetch single EMI equipment data:
  app.get("/api/getSingleEMIEquipmentData/:id", (req, res) => {
    const { id } = req.params;
    const query = "SELECT * FROM emi_calibrations_table WHERE id = ?";
    db.query(query, [id], (error, result) => {
      if (error) {
        console.error("Error fetching single EMI Equipment data", error);
        return res
          .status(500)
          .json({ error: "Error while fetching single EMI Equipment data" });
      }
      res.status(200).json(result);
    });
  });

  // API to link an uploaded calibration certificate (already stored in
  // shared-files via /api/files/upload) to an EMI equipment row:
  app.put("/api/emiCalibrationCertificate/:id", (req, res) => {
    const { id } = req.params;
    const { certificateName, certificatePath } = req.body;

    if (!certificatePath) {
      return res.status(400).json({ message: "certificatePath is required" });
    }

    // Look up any previously stored certificate so it can be cleaned up
    const selectSql =
      "SELECT calibration_certificate_path FROM emi_calibrations_table WHERE id = ?";
    db.query(selectSql, [id], (selectError, rows) => {
      if (selectError) {
        console.log(selectError);
        return res.status(500).json({ message: "Internal server error" });
      }

      const previousPath =
        rows && rows[0] ? rows[0].calibration_certificate_path : null;

      const updateSql =
        "UPDATE emi_calibrations_table SET calibration_certificate_name = ?, calibration_certificate_path = ? WHERE id = ?";
      db.query(
        updateSql,
        [certificateName || null, certificatePath, id],
        (updateError) => {
          if (updateError) {
            console.log(updateError);
            return res.status(500).json({ message: "Internal server error" });
          }

          // Best-effort removal of the replaced file (ignore failures)
          if (previousPath && previousPath !== certificatePath) {
            fileStorageService.deleteFile(previousPath).catch(() => {});
          }

          res
            .status(200)
            .json({ message: "Calibration certificate saved successfully" });
        },
      );
    });
  });

  // API to remove a calibration certificate from an EMI equipment row (deletes the file too):
  app.delete("/api/emiCalibrationCertificate/:id", (req, res) => {
    const { id } = req.params;

    const selectSql =
      "SELECT calibration_certificate_path FROM emi_calibrations_table WHERE id = ?";
    db.query(selectSql, [id], (selectError, rows) => {
      if (selectError) {
        console.log(selectError);
        return res.status(500).json({ message: "Internal server error" });
      }

      const filePath =
        rows && rows[0] ? rows[0].calibration_certificate_path : null;

      const updateSql =
        "UPDATE emi_calibrations_table SET calibration_certificate_name = NULL, calibration_certificate_path = NULL WHERE id = ?";
      db.query(updateSql, [id], (updateError) => {
        if (updateError) {
          console.log(updateError);
          return res.status(500).json({ message: "Internal server error" });
        }

        if (filePath) {
          fileStorageService.deleteFile(filePath).catch(() => {});
        }

        res
          .status(200)
          .json({ message: "Calibration certificate removed successfully" });
      });
    });
  });

  //API to update the EMI equipments:
  app.post("/api/updateEMIEquipment/:id", (req, res) => {
    const { formData } = req.body;

    const values = [
      formData.equipment_name,
      formData.manufacturer,
      formData.model_number,
      formData.equipment_serial_number,
      formData.uid_number,
      formData.calibration_date,
      formData.calibration_due_date,
      formData.calibration_done_by,
      formData.equipment_status,
      formData.remarks,
      formData.last_updated_by,
      formData.id,
    ];

    const sql = `UPDATE emi_calibrations_table SET 
    equipment_name = ?,
    manufacturer = ?,
    model_number = ?,
    equipment_serial_number = ?,
    uid_number = ?,
    calibration_date = ?,
    calibration_due_date = ?,
    calibration_done_by = ?,
    equipment_status = ?,
    remarks = ?,
    last_updated_by = ?
    WHERE id = ?`;

    db.query(sql, values, (error, result) => {
      if (error) {
        console.error("Error while updating data:", error);
        return res.status(500).json({ error: "Database error" });
      }
      res
        .status(200)
        .json({ message: "EMI Calibration Data updated successfully" });
    });
  });

  //API to delete the emi equipments:
  app.delete("/api/deleteEMIEquipment/:id", (req, res) => {
    const { id } = req.params;
    const sql = "DELETE FROM emi_calibrations_table WHERE id = ?";
    db.query(sql, [id], (error, result) => {
      if (error) {
        console.error("Error while deleting data:", error);
        return res.status(500).json({ error: "Database error" });
      }
      res
        .status(200)
        .json({ message: "EMI Calibration Data deleted successfully" });
    });
  });

  // Updated API for simple EMI Calibration Summary
  app.get("/api/getEMICalibrationSummary", (req, res) => {
    try {
      // Calculate dates
      const currentDate = new Date();
      const twoMonthsFromNow = new Date();
      twoMonthsFromNow.setMonth(currentDate.getMonth() + 2);

      const currentDateStr = currentDate.toISOString().split("T")[0];
      const twoMonthsFromNowStr = twoMonthsFromNow.toISOString().split("T")[0];

      // Single query to get all data at once
      const mainQuery = `
      SELECT 
        equipment_name,
        manufacturer,
        model_number,
        equipment_serial_number,
        uid_number,
        calibration_due_date,
        equipment_status,
        -- Auto-calculated calibration status
        CASE 
          WHEN calibration_due_date < ? THEN 'Expired'
          ELSE 'Up to Date'
        END AS calibration_status,
        -- Check if due in next 2 months
        CASE 
          WHEN calibration_due_date BETWEEN ? AND ? THEN 1
          ELSE 0
        END AS is_due_soon,
        -- Days until due
        DATEDIFF(calibration_due_date, ?) AS days_until_due
      FROM emi_calibrations_table
      ORDER BY calibration_due_date ASC
    `;

      const queryParams = [
        currentDateStr, // For expired check
        currentDateStr, // For due soon start
        twoMonthsFromNowStr, // For due soon end
        currentDateStr, // For days calculation
      ];

      db.query(mainQuery, queryParams, (error, result) => {
        if (error) {
          console.error("Error fetching EMI calibration summary:", error);
          return res.status(500).json({
            error: "Failed to fetch EMI calibration summary",
          });
        }

        // Process results to get counts and arrays
        const expiredEquipments = result.filter(
          (item) => item.calibration_status === "Expired",
        );
        const dueSoonEquipments = result.filter(
          (item) => item.is_due_soon === 1,
        );
        const upToDateCount = result.filter(
          (item) => item.calibration_status === "Up to Date",
        ).length;
        const inactiveEquipments = result.filter(
          (item) => item.equipment_status === "Inactive",
        );

        // Simple response structure with arrays
        const response = {
          // 1. Expired calibrations with names
          expired_calibrations: {
            count: expiredEquipments.length,
            equipments: expiredEquipments.map((item) => ({
              equipment_name: item.equipment_name,
              manufacturer: item.manufacturer,
              model_number: item.model_number,
              equipment_serial_number: item.equipment_serial_number,
              uid_number: item.uid_number,
              calibration_due_date: item.calibration_due_date,
              days_overdue: Math.abs(item.days_until_due),
            })),
          },

          // 2. Due in next 2 months with names
          due_next_two_months: {
            count: dueSoonEquipments.length,
            equipments: dueSoonEquipments.map((item) => ({
              equipment_name: item.equipment_name,
              manufacturer: item.manufacturer,
              model_number: item.model_number,
              equipment_serial_number: item.equipment_serial_number,
              uid_number: item.uid_number,
              calibration_due_date: item.calibration_due_date,
              days_until_due: item.days_until_due,
            })),
          },

          // 3. Up to date count (just number)
          up_to_date_count: upToDateCount,

          // 4. Inactive equipment with names
          inactive_equipments: {
            count: inactiveEquipments.length,
            equipments: inactiveEquipments.map((item) => ({
              equipment_name: item.equipment_name,
              manufacturer: item.manufacturer,
              model_number: item.model_number,
              equipment_serial_number: item.equipment_serial_number,
              uid_number: item.uid_number,
              equipment_status: item.equipment_status,
            })),
          },

          // Total count for reference
          total_equipments: result.length,
        };

        res.status(200).json(response);
      });
    } catch (error) {
      console.error("Unexpected error:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });
}

module.exports = { emiJobcardsAPIs };
