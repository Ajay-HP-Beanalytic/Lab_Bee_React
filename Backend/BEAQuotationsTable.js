// Function to handle the operations of the Item soft modules:

const { db } = require("./db");
const moment = require("moment");
const { accessOf } = require("./access/accessControl");

// Who may use the quotations: the logged-in user with the Quotations menu (Administration
// always has it). Their name, not one sent by the browser, is the one saved and notified.
async function quoteUser(req, res) {
  const me = await accessOf(req.session?.user_id);
  if (!me) {
    res.status(401).json({ error: "Please log in again" });
    return null;
  }
  if (!me.isAdmin && !me.menus.includes("quotations")) {
    res.status(403).json({ error: "You don't have access to quotations" });
    return null;
  }
  return me;
}
// Runs an async route and answers 500 when it throws (an unexpected error, not a crash)
const guarded = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error("Quotation API error:", err);
    if (!res.headersSent) res.status(500).json({ error: "Something went wrong with the quotation. Try again." });
  }
};

// A copy of every deleted quotation (the whole row), so a deletion can be looked into or undone
async function ensureDeletedTable() {
  await db.promise().query(`
    CREATE TABLE IF NOT EXISTS bea_quotations_deleted (
      id             INT NOT NULL AUTO_INCREMENT,
      quotation_id   INT NOT NULL,
      quotation_ids  VARCHAR(255) DEFAULT NULL,
      quotation_row  LONGTEXT NOT NULL,
      deleted_by     VARCHAR(255) NOT NULL,
      deleted_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quotation_id (quotation_id)
    )`);
}

// ---- Change log: who created, changed or deleted a quotation, field by field ----------------

async function ensureChangelogTable() {
  await db.promise().query(`
    CREATE TABLE IF NOT EXISTS bea_quotations_changelog (
      id            INT NOT NULL AUTO_INCREMENT,
      quotation_id  INT NOT NULL,
      quotation_ids VARCHAR(255) DEFAULT NULL,
      action_type   VARCHAR(20) NOT NULL,
      table_name    VARCHAR(50) NOT NULL,
      field_name    VARCHAR(255) DEFAULT NULL,
      old_value     TEXT,
      new_value     TEXT,
      changed_by    VARCHAR(255) NOT NULL,
      user_role     VARCHAR(255) DEFAULT NULL,
      changed_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_quotation_id (quotation_id)
    )`);
}

// The quotation's own fields: [column, label]
const LOGGED_FIELDS = [
  ["quotation_ids", "Quotation ID"],
  ["company_name", "Company Name"],
  ["company_address", "Company Address"],
  ["customer_id", "Company ID"],
  ["kind_attention", "Contact Person"],
  ["customer_email", "Customer Email"],
  ["customer_contact_number", "Contact Number"],
  ["customer_referance", "Customer Reference"],
  ["quote_given_date", "Quote Given Date"],
  ["project_name", "Project Name"],
  ["quote_category", "Quote Type"],
  ["quote_version", "Version"],
  ["total_amount", "Taxable Amount"],
];
// The fields of a test line: [key, label]
const LINE_FIELDS = [
  ["testDescription", "Test Description"],
  ["sacNo", "SAC No"],
  ["duration", "Duration / Quantity"],
  ["unit", "Unit"],
  ["perUnitCharge", "Per Unit Charge"],
  ["amount", "Amount"],
  ["module_id", "Module"],
];
const shown = (v) => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return moment(v).format("YYYY-MM-DD");
  return String(v).trim();
};
// "12" and "12.00" are the same; text is compared as it is
const same = (a, b) => {
  const x = shown(a);
  const y = shown(b);
  if (x === y) return true;
  return x !== "" && y !== "" && !isNaN(Number(x)) && !isNaN(Number(y)) && Number(x) === Number(y);
};
const linesOf = (tests) => {
  try {
    const l = typeof tests === "string" ? JSON.parse(tests || "[]") : tests;
    return Array.isArray(l) ? l : [];
  } catch (e) {
    return [];
  }
};
const lineText = (l) =>
  [l.testDescription || (l.module_id ? `Module ${l.module_id}` : ""), l.amount !== undefined && l.amount !== "" ? `Amount ${l.amount}` : ""]
    .filter(Boolean)
    .join(", ");

// The changes between the saved row and the new values: [{table_name, field_name, old_value, new_value}]
function quotationChanges(oldRow, newRow) {
  const out = [];
  for (const [col, label] of LOGGED_FIELDS) {
    if (!same(oldRow[col], newRow[col])) out.push({ table_name: "quotation", field_name: label, old_value: shown(oldRow[col]), new_value: shown(newRow[col]) });
  }
  const before = linesOf(oldRow.tests);
  const after = linesOf(newRow.tests);
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i];
    const b = after[i];
    if (a && !b) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}`, old_value: lineText(a), new_value: "(removed)" });
    else if (!a && b) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}`, old_value: "(added)", new_value: lineText(b) });
    else
      for (const [key, label] of LINE_FIELDS) {
        if (!same(a[key], b[key])) out.push({ table_name: "quotation_lines", field_name: `Line ${i + 1}: ${label}`, old_value: shown(a[key]), new_value: shown(b[key]) });
      }
  }
  return out;
}

// Write change log rows (q: db.promise() or a connection in a transaction)
async function logChanges(q, quotation, actionType, changes, me) {
  if (!changes.length) return;
  await q.query(
    "INSERT INTO bea_quotations_changelog (quotation_id, quotation_ids, action_type, table_name, field_name, old_value, new_value, changed_by, user_role) VALUES ?",
    [changes.map((c) => [quotation.id, quotation.quotation_ids, actionType, c.table_name, c.field_name, c.old_value ?? null, c.new_value ?? null, me.user.name, me.role || null])],
  );
}

function mainQuotationsTableAPIs(app, io, labbeeUsers) {
  ensureDeletedTable().catch((err) => console.error("Could not create bea_quotations_deleted:", err));
  ensureChangelogTable().catch((err) => console.error("Could not create bea_quotations_changelog:", err));
  const usersToNotifyQuotation = JSON.parse(
    process.env.USERS_TO_BE_NOTIFY_ABOUT_QUOTATION
  );

  // Function to store the notifications to the table:
  const saveNotificationToDatabase = async (
    message,
    receivedAt,
    usersToBeNotified,
    sender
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

    // the promise form: without a callback a failed insert is an unhandled error event
    try {
      await db.promise().execute(query, values);
      console.log("Notification saved to the database successfully");
    } catch (err) {
      console.error("Error saving notification to the database:", err);
    }
  };

  ///////////////////////////////////////////////////////////////////////////////////////////////////////////

  // To store the table data in the 'bea_quotations_table' table:
  app.post("/api/quotation", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const {
      quotationIdString,
      companyName,
      toCompanyAddress,
      selectedDate,
      customerId,
      customerReferance,
      kindAttention,
      customerEmail,
      customerContactNumber,
      projectName,
      quoteCategory,
      quoteVersion,
      taxableAmount,
      totalAmountWords,
      tableData,
    } = req.body;
    // "Quote Given By" and the notification sender: the logged-in user
    const quotationCreatedBy = me.user.name;
    const loggedInUser = me.user.name;

    const sql =
      "INSERT INTO bea_quotations_table(quotation_ids, company_name, company_address, quote_given_date, customer_id, customer_email, customer_contact_number, customer_referance, kind_attention, project_name, quote_category, quote_version, total_amount, total_taxable_amount_in_words, quote_created_by, tests) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)";

    db.query(
      sql,
      [
        quotationIdString,
        companyName,
        toCompanyAddress,
        selectedDate,
        String(customerId || "").toUpperCase(),
        customerEmail,
        customerContactNumber,
        customerReferance,
        kindAttention,
        projectName,
        quoteCategory,
        quoteVersion,
        taxableAmount,
        totalAmountWords,
        quotationCreatedBy,
        JSON.stringify(tableData),
      ],
      (error, result) => {
        if (error) {
          // Handle duplicate key error specifically
          if (
            error.code === "ER_DUP_ENTRY" &&
            error.sqlMessage.includes("quotation_ids")
          ) {
            return res.status(409).json({
              error: "Quotation ID already exists. Please try again.",
              code: "DUPLICATE_ID",
            });
          }
          console.error("Quotation create failed:", error);
          return res.status(500).json({ error: "The quotation could not be saved" });
        }

        // change log: the quotation was created (a failed log write does not undo the save)
        logChanges(db.promise(), { id: result.insertId, quotation_ids: quotationIdString }, "CREATE", [
          { table_name: "quotation", field_name: "Quotation", old_value: null, new_value: `${quotationIdString} (${quoteCategory || "no type"}, taxable amount ${taxableAmount ?? 0})` },
        ], me).catch((err) => console.error("Quotation change log (create) failed:", err));

        // for (let socketId in labbeeUsers) {
        //   if (
        //     departmentsToNotify.includes(labbeeUsers[socketId].department) &&
        //     labbeeUsers[socketId].username !== loggedInUser
        //   ) {
        //     let message = `New Quotation: ${quotationIdString} created, by ${loggedInUser}`;

        //     io.to(socketId).emit("new_quote_created_notification", {
        //       message: message,
        //       sender: loggedInUser,
        //     });
        //   }
        // }

        const currentTimestampForSlotBooking = new Date().toISOString();

        let message = `New Quotation: ${quotationIdString} created, by ${loggedInUser}`;
        let usersToNotifyNewQuotation = [
          "Administrator",
          "Accounts Admin",
          "Accounts Executive",
          "Marketing Manager",
        ];

        for (let socketId in labbeeUsers) {
          const user = labbeeUsers[socketId];

          if (
            usersToNotifyQuotation.includes(user.role) &&
            user.name !== loggedInUser
          ) {
            io.to(socketId).emit("new_quote_created_notification", {
              message: message,
              sender: loggedInUser,
              receivedAt: currentTimestampForSlotBooking,
            });

            if (!usersToNotifyNewQuotation.includes(user.role)) {
              usersToNotifyNewQuotation.push(user.role);
            }
          }
        }

        // Save the notification in the database
        saveNotificationToDatabase(
          message,
          currentTimestampForSlotBooking,
          usersToNotifyQuotation, // every configured role, not only the ones online now (the others see it in the bell later)
          loggedInUser
        );

        return res.status(200).json(result);
      }
    );
  }));

  // To fetch the quoatation data from the 'bea_quotations_table' based on the quoatation id:
  app.get("/api/quotation/:id", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const id = req.params.id;
    if (!id)
      return res
        .status(400)
        .json({ error: "quotationID is missing or invalid" });

    let sql = "SELECT * FROM bea_quotations_table WHERE id = ?";

    db.query(sql, [id], (error, result) => {
      if (error) return res.status(500).json({ error: "The quotation could not be loaded" });
      return res.status(200).json(result);
    });
  }));

  // The change log of a quotation, newest first (kept after a quotation is deleted)
  app.get("/api/quotation/:id/changelog", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, error: "quotationID is missing or invalid" });
    const [rows] = await db.promise().query(
      "SELECT id, quotation_ids, action_type, table_name, field_name, old_value, new_value, changed_by, user_role, changed_at FROM bea_quotations_changelog WHERE quotation_id = ? ORDER BY changed_at DESC, id DESC",
      [id],
    );
    res.json({ success: true, auditTrail: rows });
  }));

  // Delete a quotation: Administration only. The whole row is first copied to
  // bea_quotations_deleted (who and when), and both happen together or not at all.
  app.delete("/api/quotation/:id", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    if (!me.isAdmin) return res.status(403).json({ error: "Only Administration can delete a quotation" });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "quotationID is missing or invalid" });

    const conn = await db.promise().getConnection();
    try {
      await conn.beginTransaction();
      const [[row]] = await conn.query("SELECT * FROM bea_quotations_table WHERE id = ? FOR UPDATE", [id]);
      if (!row) {
        await conn.rollback();
        return res.status(404).json({ error: "This quotation was not found. It may already be deleted." });
      }
      await conn.query(
        "INSERT INTO bea_quotations_deleted (quotation_id, quotation_ids, quotation_row, deleted_by) VALUES (?, ?, ?, ?)",
        [row.id, row.quotation_ids, JSON.stringify(row), me.user.name],
      );
      await logChanges(conn, row, "DELETE", [
        { table_name: "quotation", field_name: "Quotation", old_value: `${row.quotation_ids} (${row.company_name || ""})`, new_value: "(deleted)" },
      ], me);
      await conn.query("DELETE FROM bea_quotations_table WHERE id = ?", [id]);
      await conn.commit();
      console.log(`Quotation ${row.quotation_ids} (id ${id}) deleted by ${me.user.name}`);
      return res.status(200).json({ deleted: row.quotation_ids });
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }));

  // To update the quoatation data in the 'bea_quotations_table':
  app.post("/api/quotation/:id", guarded(async (req, res) => {
    const me = await quoteUser(req, res);
    if (!me) return;
    const id = req.params.id;
    if (!id)
      return res
        .status(400)
        .json({ error: "quotationID is missing or invalid" });

    const {
      quotationIdString,
      companyName,
      toCompanyAddress,
      selectedDate,
      customerId,
      customerEmail,
      customerContactNumber,
      customerReferance,
      kindAttention,
      projectName,
      quoteCategory,
      quoteVersion,
      taxableAmount,
      totalAmountWords,
      tableData,
    } = req.body;
    // the notification sender: the logged-in user ("Quote Given By" is not changed by an update)
    const loggedInUser = me.user.name;

    // the quotation as saved, for the change log
    const [[savedRow]] = await db.promise().query("SELECT * FROM bea_quotations_table WHERE id = ?", [id]);
    if (!savedRow) return res.status(404).json({ error: "This quotation was not found. It may have been deleted." });

    let sql = `UPDATE bea_quotations_table 
                    SET quotation_ids=?, 
                    company_name=?, 
                    company_address=?, 
                    kind_attention=?, 
                    customer_id=?, 
                    customer_email=?, 
                    customer_contact_number=?,
                    customer_referance=?, 
                    quote_given_date=?, 
                    project_name=?,
                    quote_category=?,
                    quote_version=?,
                    total_amount=?,  
                    total_taxable_amount_in_words=?, 
                    tests=? 
                    WHERE id = ?`;

    db.query(
      sql,
      [
        quotationIdString,
        companyName,
        toCompanyAddress,
        kindAttention,
        String(customerId || "").toUpperCase(),
        customerEmail,
        customerContactNumber,
        customerReferance,
        selectedDate,
        projectName,
        quoteCategory,
        quoteVersion,
        taxableAmount,
        totalAmountWords,
        JSON.stringify(tableData),
        id,
      ],
      (error, result) => {
        if (error) {
          if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({ error: "Another quotation already has this quotation ID", code: "DUPLICATE_ID" });
          }
          console.error("Quotation update failed:", error);
          return res.status(500).json({ error: "The changes could not be saved" });
        }

        // change log: each field that changed (a failed log write does not undo the save)
        const changes = quotationChanges(savedRow, {
          quotation_ids: quotationIdString,
          company_name: companyName,
          company_address: toCompanyAddress,
          customer_id: String(customerId || "").toUpperCase(),
          kind_attention: kindAttention,
          customer_email: customerEmail,
          customer_contact_number: customerContactNumber,
          customer_referance: customerReferance,
          quote_given_date: selectedDate,
          project_name: projectName,
          quote_category: quoteCategory,
          quote_version: quoteVersion,
          total_amount: taxableAmount,
          tests: tableData,
        });
        logChanges(db.promise(), { id: savedRow.id, quotation_ids: quotationIdString }, "UPDATE", changes, me).catch((err) =>
          console.error("Quotation change log (update) failed:", err),
        );

        // const departmentsToNotify = ["Administration", "Accounts", "Marketing"];

        // for (let socketId in labbeeUsers) {
        //   if (
        //     departmentsToNotify.includes(labbeeUsers[socketId].department) &&
        //     labbeeUsers[socketId].username !== loggedInUser
        //   ) {
        //     let message = `Quotation: ${quotationIdString} updated, by ${loggedInUser}`;

        //     io.to(socketId).emit("quote_update_notification", {
        //       message: message,
        //       sender: loggedInUser,
        //     });
        //   }
        // }

        const currentTimestampForSlotBooking = new Date().toISOString();

        let message = `Quotation: ${quotationIdString} updated, by ${loggedInUser}`;
        let usersToNotifyQuoteUpdate = [
          "Administrator",
          "Accounts Admin",
          "Accounts Executive",
          "Marketing Manager",
        ];

        for (let socketId in labbeeUsers) {
          const user = labbeeUsers[socketId];

          if (
            usersToNotifyQuotation.includes(user.role) &&
            user.name !== loggedInUser
          ) {
            io.to(socketId).emit("quote_update_notification", {
              message: message,
              sender: loggedInUser,
              receivedAt: currentTimestampForSlotBooking,
            });

            if (!usersToNotifyQuoteUpdate.includes(user.role)) {
              usersToNotifyQuoteUpdate.push(user.role);
            }
          }
        }

        // Save the quote update notification in the database
        saveNotificationToDatabase(
          message,
          currentTimestampForSlotBooking,
          usersToNotifyQuotation, // every configured role, not only the ones online now (the others see it in the bell later)
          loggedInUser
        );

        return res.status(200).json(result);
      }
    );
  }));

  // To fetch the last saved quotation Id from the table envi_tests_quotes_data table:
  app.get("/api/getLatestQuotationID", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const latestQIdFromETQT =
      "SELECT quotation_ids FROM bea_quotations_table ORDER BY id DESC LIMIT 1 ";
    db.query(latestQIdFromETQT, (error, result) => {
      if (error) {
        console.error("Error fetching the latest quotation ID:", error);
        return res.status(500).json({ error: "Could not read the last quotation number" });
      }
      if (result.length === 0) {
        res.send([
          {
            quotation_ids: "BEA/TS//-000",
          },
        ]);
      } else {
        res.send(result);
      }
    });
  }));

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

  // Excel export of the quotations shown on the dashboard: a date range (from / to), or
  // a year and month (month 1-12); q: search text. Sheets: the quotations, and their test lines.
  app.get("/api/quotations/export", async (req, res) => {
    try {
      const { accessOf } = require("./access/accessControl");
      const { sendWorkbook } = require("./services/excelExport");
      const me = await accessOf(req.session?.user_id);
      if (!me) return res.status(401).json({ message: "Please log in again" });
      if (!me.isAdmin && !me.menus.includes("quotations")) return res.status(403).json({ message: "You don't have access to quotations" });

      const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
      let from;
      let to;
      if (isDate(req.query.from) && isDate(req.query.to)) {
        from = req.query.from;
        to = req.query.to;
      } else {
        const year = parseInt(req.query.year);
        const month = parseInt(req.query.month); // 1-12, or none for the whole year
        if (!year) return res.status(400).json({ message: "Choose a year / month or a date range" });
        const start = moment({ year, month: month ? month - 1 : 0, day: 1 });
        from = start.format("YYYY-MM-DD");
        to = start.clone().endOf(month ? "month" : "year").format("YYYY-MM-DD");
      }
      const text = String(req.query.q || "").trim().slice(0, 100);
      const like = `%${text}%`;
      const [quotes] = await db.promise().query(
        `SELECT * FROM bea_quotations_table
         WHERE quote_given_date BETWEEN ? AND ?
           ${text ? "AND (quotation_ids LIKE ? OR company_name LIKE ? OR quote_category LIKE ? OR quote_created_by LIKE ? OR project_name LIKE ? OR kind_attention LIKE ?)" : ""}
         ORDER BY quote_given_date, id`,
        [from, to, ...(text ? Array(6).fill(like) : [])],
      );

      // Test lines (stored as JSON in "tests"), one row each with the quotation it belongs to
      const lines = [];
      const quotations = quotes.map((q) => {
        let tests = [];
        try {
          tests = typeof q.tests === "string" ? JSON.parse(q.tests || "[]") : q.tests || [];
        } catch (e) {
          tests = [];
        }
        if (!Array.isArray(tests)) tests = [];
        tests.forEach((t, i) =>
          lines.push({
            quotation_ids: q.quotation_ids,
            company_name: q.company_name,
            quote_given_date: q.quote_given_date,
            quote_category: q.quote_category,
            line: i + 1,
            ...(t && typeof t === "object" ? t : { value: t }),
          }),
        );
        const { tests: _omit, ...rest } = q;
        return { ...rest, test_lines: tests.length };
      });

      await sendWorkbook(res, `Quotations ${from} to ${to}.xlsx`, [
        {
          name: "Summary",
          rows: [
            { item: "From", value: moment(from).format("DD MMM YYYY") },
            { item: "To", value: moment(to).format("DD MMM YYYY") },
            { item: "Search", value: text || "(none)" },
            { item: "Quotations", value: quotations.length },
            { item: "Test lines", value: lines.length },
            { item: "Exported by", value: me.user.name },
            { item: "Exported at", value: moment().format("DD MMM YYYY, HH:mm") },
          ],
        },
        { name: "Quotations", rows: quotations },
        { name: "Test lines", rows: lines },
      ]);
    } catch (error) {
      console.error("Quotations export failed:", error);
      if (!res.headersSent) res.status(500).json({ message: "The export failed" });
    }
  });

  // Fetch the all quotation data from the 'bea_quotations_table' table :
  app.get("/api/getQuotationData", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const { year, month } = req.query;
    // Convert month name to month number
    const monthNumber = monthNames.indexOf(month) + 1;

    if (monthNumber === 0 || !year) {
      return res.status(400).json({ error: "Invalid year or month format" });
    }

    const quotesList = `SELECT 
                                id, quotation_ids, company_name, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS formatted_quote_given_date, quote_category, quote_created_by 
                            FROM 
                                bea_quotations_table
                            WHERE 
                                MONTH(quote_given_date) = ? AND YEAR(quote_given_date) = ?
                            ORDER BY quote_given_date, id
                                `;

    db.query(quotesList, [monthNumber, year], (error, result) => {
      if (error) {
        console.error("Error fetching Quotes data:", error);
        res.status(500).json({ error: "Failed to retrieve Quotes data" });
      } else {
        res.status(200).json(result);
      }
    });
  }));

  ///////////////////////////////////////////////////////////////
  app.get("/api/getQuoteYearMonth", (req, res) => {
    const sqlQuery = `
        SELECT 
            DISTINCT DATE_FORMAT(quote_given_date, '%b') AS month,
            DATE_FORMAT(quote_given_date, '%Y') AS year,
            MONTH(quote_given_date) AS monthNumber
        FROM bea_quotations_table
        ORDER BY year ASC, monthNumber ASC`;

    db.query(sqlQuery, (error, result) => {
      if (error) {
        return res
          .status(500)
          .json({ error: "An error occurred while fetching data" });
      }

      const formattedData = result.map((row) => ({
        month: row.month,
        year: row.year,
      }));
      res.json(formattedData);
    });
  });

  // Add this new API endpoint
  app.get("/api/getQuoteDateOptions", (req, res) => {
    const yearsQuery = `
      SELECT DISTINCT YEAR(quote_given_date) as year 
      FROM bea_quotations_table 
      WHERE quote_given_date IS NOT NULL 
      ORDER BY year DESC
    `;

    const monthsQuery = `
      SELECT DISTINCT MONTH(quote_given_date) as month,
                     MONTHNAME(quote_given_date) as month_name
      FROM bea_quotations_table 
      WHERE quote_given_date IS NOT NULL 
      ORDER BY month ASC
    `;

    // Execute both queries
    db.query(yearsQuery, (yearError, yearResults) => {
      if (yearError) {
        console.error("Error fetching years:", yearError);
        return res.status(500).json({ error: "Failed to fetch date options" });
      }

      db.query(monthsQuery, (monthError, monthResults) => {
        if (monthError) {
          console.error("Error fetching months:", monthError);
          return res
            .status(500)
            .json({ error: "Failed to fetch date options" });
        }

        res.status(200).json({
          years: yearResults.map((row) => row.year),
          months: monthResults.map((row) => ({
            value: row.month,
            label: row.month_name,
          })),
        });
      });
    });
  });

  // 2. Add API to get months for selected year
  app.get("/api/getAvailableQuoteMonthsForYear", (req, res) => {
    const { year } = req.query;

    if (!year) {
      return res.status(400).json({ error: "Year parameter is required" });
    }

    const monthsQuery = `
      SELECT DISTINCT 
        MONTH(quote_given_date) as month_number,
        MONTHNAME(quote_given_date) as month_name
      FROM bea_quotations_table 
      WHERE YEAR(quote_given_date) = ? AND quote_given_date IS NOT NULL
      ORDER BY month_number ASC
    `;

    db.query(monthsQuery, [year], (error, results) => {
      if (error) {
        console.error("Error fetching months for year:", error);
        return res.status(500).json({ error: "Failed to fetch months" });
      }

      const formattedMonths = results.map((row) => ({
        value: row.month_number,
        label: row.month_name,
      }));

      res.status(200).json(formattedMonths);
    });
  });

  ////////////////////////////////////////////////////

  // Get the Quotations between two date ranges:
  app.get("/api/getQuotesDataBwTwoDates", guarded(async (req, res) => {
    if (!(await quoteUser(req, res))) return;
    const { selectedQuoteDateRange } = req.query;

    if (!selectedQuoteDateRange || typeof selectedQuoteDateRange !== "string") {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const [fromDate, toDate] = selectedQuoteDateRange.split(" - ");

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: "Invalid date range format" });
    }

    const getQTColumns = `
                            SELECT
                                id, quotation_ids, company_name, DATE_FORMAT(quote_given_date, '%Y-%m-%d') AS formatted_quote_given_date, quote_category, quote_created_by
                            FROM
                                bea_quotations_table
                            WHERE
                                quote_given_date BETWEEN ? AND ?
                        `;

    db.query(getQTColumns, [fromDate, toDate], (error, result) => {
      if (error) {
        return res.status(500).json({
          error:
            "An error occurred while fetching Quotations between the selected date",
        });
      }
      res.send(result);
    });
  }));

  //API to fetch the total monthwise quotations count:
  app.get("/api/getLastSixMonthsQuotesCount", (req, res) => {
    const sqlQuery = `
    SELECT 
      DATE_FORMAT(quote_given_date, '%Y-%b') AS month_year,
      COUNT(*) AS quote_count
    FROM 
        bea_quotations_table
    WHERE
        quote_given_date >= DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL 5 MONTH), '%Y-%m-01')
    GROUP BY 
        month_year
    ORDER BY 
        MIN(quote_given_date) ASC
    LIMIT 6
        `;

    db.query(sqlQuery, (error, result) => {
      if (error) {
        console.error("SQL error:", error.message); // Log the exact SQL error
        return res.status(500).json({
          error: "Error while fetching the monthwise quotes list",
          details: error.message,
        });
      }
      res.send(result);
    });
  });
}

module.exports = { mainQuotationsTableAPIs, quotationChanges };
