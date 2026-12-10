const { db } = require("./db");
const { accessOf } = require("./access/accessControl");

// Job card search on the TS1 and TS2 (EMI) dashboards: the job cards opened in the period the
// dashboard shows (from / to: its month or date range), in one chosen field or in all of them.
// Returns the same columns as the month lists.

const like = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// field -> SQL conditions (each uses one "?" for the LIKE text)
const LABS = {
  ts1: {
    select: `SELECT j.id, j.jc_number, DATE_FORMAT(j.jc_open_date, '%d-%m-%Y') AS jc_open_date, j.company_name, j.jc_status,
                    DATE_FORMAT(j.jc_closed_date, '%d-%m-%Y') AS jc_closed_date, j.last_updated_by, j.jc_owner, j.jc_support_staff
             FROM bea_jobcards j`,
    where: "j.jc_category = 'TS1'",
    openDate: "j.jc_open_date",
    order: "j.jc_open_date DESC, j.id DESC",
    fields: {
      jc: ["j.jc_number LIKE ?"],
      company: ["j.company_name LIKE ?"],
      customer: ["j.customer_name LIKE ?", "j.customer_email LIKE ?"],
      project: ["j.project_name LIKE ?"],
      eut: [
        `EXISTS (SELECT 1 FROM eut_details e WHERE e.jc_number = j.jc_number AND
           (e.nomenclature LIKE ? OR e.eutDescription LIKE ? OR e.partNo LIKE ? OR e.modelNo LIKE ? OR e.serialNo LIKE ?))`,
      ],
      test: [
        "EXISTS (SELECT 1 FROM jc_tests t WHERE t.jc_number = j.jc_number AND (t.test LIKE ? OR t.testStandard LIKE ?))",
        "EXISTS (SELECT 1 FROM tests_details d WHERE d.jc_number = j.jc_number AND (d.testName LIKE ? OR d.standard LIKE ?))",
      ],
      chamber: ["EXISTS (SELECT 1 FROM tests_details c WHERE c.jc_number = j.jc_number AND c.testChamber LIKE ?)"],
      srf: ["j.srf_number LIKE ?", "j.po_number LIKE ?", "j.dcform_number LIKE ?"],
    },
  },
  ts2: {
    select: `SELECT j.id, j.jcNumber, DATE_FORMAT(j.jcOpenDate, '%d-%m-%Y') AS jcOpenDate, j.companyName, j.jcStatus,
                    DATE_FORMAT(j.jcClosedDate, '%d-%m-%Y') AS jcClosedDate, j.lastUpdatedBy
             FROM emi_jobcards j`,
    where: "1 = 1",
    openDate: "j.jcOpenDate",
    order: "j.jcOpenDate DESC, j.id DESC",
    fields: {
      jc: ["j.jcNumber LIKE ?"],
      company: ["j.companyName LIKE ?"],
      customer: ["j.customerName LIKE ?", "j.customerEmail LIKE ?"],
      project: ["j.projectName LIKE ?"],
      eut: [
        `EXISTS (SELECT 1 FROM emi_eut_table e WHERE e.jcNumber = j.jcNumber AND
           (e.eutName LIKE ? OR e.eutPartNumber LIKE ? OR e.eutModelNumber LIKE ? OR e.eutSerialNumber LIKE ?))`,
        "EXISTS (SELECT 1 FROM emi_tests_details_table d WHERE d.jcNumber = j.jcNumber AND (d.eutName LIKE ? OR d.eutSerialNumber LIKE ?))",
      ],
      test: [
        "EXISTS (SELECT 1 FROM emi_tests_table t WHERE t.jcNumber = j.jcNumber AND (t.testName LIKE ? OR t.testStandard LIKE ?))",
        "EXISTS (SELECT 1 FROM emi_tests_details_table d WHERE d.jcNumber = j.jcNumber AND (d.testName LIKE ? OR d.testStandard LIKE ?))",
      ],
      // EMI: the chamber / test machine used for each test
      chamber: ["EXISTS (SELECT 1 FROM emi_tests_details_table c WHERE c.jcNumber = j.jcNumber AND c.testMachine LIKE ?)"],
      srf: ["j.srfNumber LIKE ?", "j.poNumber LIKE ?", "j.quoteNumber LIKE ?"],
    },
  },
};

const MAX_ROWS = 300;

function jobcardSearchAPIs(app) {
  app.get("/api/jobcards/search", async (req, res) => {
    try {
      const access = await accessOf(req.session?.user_id);
      if (!access) return res.status(401).json({ message: "Please log in again" });
      const spec = LABS[req.query.lab];
      if (!spec) return res.status(400).json({ message: "Which job cards?" });
      const q = String(req.query.q || "").trim().slice(0, 100);
      if (q.length < 2) return res.json({ rows: [], more: false });
      // the period shown on the dashboard (open date, both days included)
      const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
      const { from, to } = req.query;
      if (!isDay(from) || !isDay(to) || from > to) return res.status(400).json({ message: "Pick a month or a date range to search in" });
      const field = spec.fields[req.query.field] ? req.query.field : "all";
      const conditions = field === "all" ? Object.values(spec.fields).flat() : spec.fields[field];
      const params = [from, to];
      for (const c of conditions) for (let i = 0; i < (c.match(/\?/g) || []).length; i++) params.push(like(q));
      const [rows] = await db
        .promise()
        .query(
          `${spec.select} WHERE ${spec.where} AND ${spec.openDate} >= ? AND ${spec.openDate} < DATE_ADD(?, INTERVAL 1 DAY)
             AND (${conditions.join(" OR ")}) ORDER BY ${spec.order} LIMIT ${MAX_ROWS + 1}`,
          params,
        );
      res.json({ rows: rows.slice(0, MAX_ROWS), more: rows.length > MAX_ROWS });
    } catch (err) {
      console.error("Job card search error:", err);
      res.status(500).json({ message: "Could not search the job cards" });
    }
  });
}

module.exports = { jobcardSearchAPIs };
