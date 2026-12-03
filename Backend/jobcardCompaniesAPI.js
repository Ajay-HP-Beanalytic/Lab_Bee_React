const { db } = require("./db");
const { accessOf } = require("./access/accessControl");

// Saved companies (the customer list of Quotation Essentials, customers_details) on the
// TS1 and TS2 job cards: pick one to fill the company name and address, or save a new
// company typed on a job card. Job card users only add companies; changes to saved ones
// stay in Quotation Essentials.

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });
const JOBCARD_MENUS = ["ts1_jobcards", "ts2_jobcards", "quotation_essentials"];
const nameKey = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");

async function jobcardUser(req) {
  const me = await accessOf(req.session?.user_id);
  if (!me) throw fail(401, "Please log in again");
  if (!me.isAdmin && !JOBCARD_MENUS.some((m) => me.menus.includes(m))) throw fail(403, "You don't have access to job cards");
  return me;
}

// Company code from the name: the first letters of its words (Bharat Electronics Limited -> BEL),
// with a number when another company has it
async function newCode(name) {
  const words = String(name).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  let code = (words.length > 1 ? words.map((w) => w[0]).join("") : words[0] || "C").slice(0, 6);
  if (code.length < 2) code = (words[0] || "CO").slice(0, 4);
  const taken = new Set((await query("SELECT UPPER(company_id) AS c FROM customers_details WHERE UPPER(company_id) LIKE ?", [`${code}%`])).map((r) => r.c));
  if (!taken.has(code)) return code;
  for (let n = 2; ; n++) if (!taken.has(`${code}${n}`)) return `${code}${n}`;
}

let hasCreatedBy = null;
async function createdByColumn() {
  if (hasCreatedBy === null) {
    const [c] = await query(
      "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'customers_details' AND COLUMN_NAME = 'created_by'",
    );
    hasCreatedBy = c.n > 0;
  }
  return hasCreatedBy;
}

async function list(req) {
  await jobcardUser(req);
  const rows = await query(
    "SELECT id, company_name, company_address FROM customers_details WHERE TRIM(IFNULL(company_name, '')) <> '' ORDER BY company_name",
  );
  return { companies: rows.map((r) => ({ id: r.id, name: String(r.company_name).trim(), address: r.company_address || "" })) };
}

// POST { name, address }
async function add(req) {
  const me = await jobcardUser(req);
  const name = String(req.body?.name || "").trim().replace(/\s+/g, " ").slice(0, 1000);
  const address = String(req.body?.address || "").trim().slice(0, 2000);
  if (!name) throw fail(400, "Enter the company name");
  if (!address) throw fail(400, "Enter the company address to save the company");
  const [same] = await query("SELECT id, company_name FROM customers_details WHERE LOWER(TRIM(company_name)) = ?", [nameKey(name)]);
  if (same) throw fail(409, `${same.company_name} is already saved`);
  const row = { company_name: name, company_address: address, company_id: await newCode(name), customer_referance: "Job card" };
  if (await createdByColumn()) row.created_by = me.user.id;
  const res = await query("INSERT INTO customers_details SET ?", [row]);
  return { company: { id: res.insertId, name, address } };
}

const handle = (fn) => async (req, res) => {
  try {
    res.json(await fn(req));
  } catch (err) {
    if (!err.status) console.error(`${req.method} ${req.path}:`, err);
    res.status(err.status || 500).json({ message: err.status ? err.message : "Something went wrong" });
  }
};

function jobcardCompaniesAPIs(app) {
  app.get("/api/jobcard-companies", handle(list));
  app.post("/api/jobcard-companies", handle(add));
}

module.exports = { jobcardCompaniesAPIs };
