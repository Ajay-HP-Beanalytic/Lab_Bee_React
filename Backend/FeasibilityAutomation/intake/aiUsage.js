// Claude usage and credits, for Admin to see what the AI costs and when to buy
// more credits (Enquiry Dashboard card; credits are entered in Quotation Settings).
//
//  ai_usage_log        - one row per Claude call: feature, model, tokens, estimated cost
//  ai_credit_purchases - credits bought on the Claude Console (amount, date, expiry)
//
// The Claude API does not report the prepaid balance, so "left" is the credits
// entered here minus the cost Lab Bee works out from the tokens it logged. Calls
// made outside Lab Bee with the same key are not counted.

const { db } = require("../../db");
const { PRICES } = require("./modelPrices");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

const FEATURES = {
  email_intake: "Email reading",
  test_lines: "Test lines",
  customer_profile: "Customer details",
  scope_classifier: "NABL scope types",
  other: "Other",
};

let ready = null;
const createTables = () => {
  if (!ready) {
    ready = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS ai_usage_log (
          id                 INT NOT NULL AUTO_INCREMENT,
          feature            VARCHAR(40) NOT NULL,
          model              VARCHAR(100) DEFAULT NULL,
          input_tokens       INT NOT NULL DEFAULT 0,
          cache_write_tokens INT NOT NULL DEFAULT 0,
          cache_read_tokens  INT NOT NULL DEFAULT 0,
          output_tokens      INT NOT NULL DEFAULT 0,
          cost_usd           DECIMAL(12,6) DEFAULT NULL,
          created_at         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(id),
          KEY idx_ai_usage_created (created_at)
        )`);
      await query(`
        CREATE TABLE IF NOT EXISTS ai_credit_purchases (
          id           INT NOT NULL AUTO_INCREMENT,
          amount_usd   DECIMAL(10,2) NOT NULL,
          purchased_on DATE NOT NULL,
          expires_on   DATE DEFAULT NULL,
          note         VARCHAR(255) DEFAULT NULL,
          added_by     INT DEFAULT NULL,
          created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY(id)
        )`);
      // First time: copy the email-reading usage already stored with the emails
      // (their input tokens include cached ones, so the cost is a little high)
      const [{ n }] = await query("SELECT COUNT(*) AS n FROM ai_usage_log");
      if (!n) {
        const rows = await query(
          `SELECT model, input_tokens, output_tokens, COALESCE(updated_at, created_at) AS at
             FROM inbound_emails WHERE input_tokens IS NOT NULL AND model IS NOT NULL`,
        ).catch(() => []);
        const values = rows.map((r) => [
          "email_intake", r.model, r.input_tokens || 0, 0, 0, r.output_tokens || 0,
          costOf(r.model, { input_tokens: r.input_tokens, output_tokens: r.output_tokens }), r.at,
        ]);
        if (values.length) {
          await query(
            `INSERT INTO ai_usage_log (feature, model, input_tokens, cache_write_tokens, cache_read_tokens,
               output_tokens, cost_usd, created_at) VALUES ?`,
            [values],
          );
        }
      }
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
};

// Estimated cost in USD of one response: cache writes at 1.25x and cache reads
// at 0.1x the input price. null when the model's price is not known.
const costOf = (model, usage = {}) => {
  const p = PRICES[model];
  if (!p) return null;
  const input =
    (usage.input_tokens || 0) +
    1.25 * (usage.cache_creation_input_tokens || 0) +
    0.1 * (usage.cache_read_input_tokens || 0);
  return (input * p.input + (usage.output_tokens || 0) * p.output) / 1e6;
};

// Log one Claude response. Never throws: logging must not break the feature.
const logUsage = async (feature, model, usage) => {
  if (!usage) return;
  try {
    await createTables();
    await query(
      `INSERT INTO ai_usage_log (feature, model, input_tokens, cache_write_tokens, cache_read_tokens, output_tokens, cost_usd)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        FEATURES[feature] ? feature : "other",
        model || null,
        usage.input_tokens || 0,
        usage.cache_creation_input_tokens || 0,
        usage.cache_read_input_tokens || 0,
        usage.output_tokens || 0,
        costOf(model, usage),
      ],
    );
  } catch (err) {
    console.error("AI usage log failed:", err.message);
  }
};

const LOW_LEFT_USD = 5; // warn below this
const EXPIRY_WARN_DAYS = 30;

const round = (v, d = 2) => (v === null || v === undefined ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);

// Credits, use and cost for the Admin card
const summary = async () => {
  await createTables();
  const purchases = await query("SELECT * FROM ai_credit_purchases ORDER BY purchased_on DESC, id DESC");
  const today = new Date().toISOString().slice(0, 10);
  const active = purchases.filter((p) => !p.expires_on || String(toDate(p.expires_on)) >= today);
  const since = active.length ? toDate(active.map((p) => toDate(p.purchased_on)).sort()[0]) : null;

  const [used] = since
    ? await query("SELECT COALESCE(SUM(cost_usd), 0) AS cost FROM ai_usage_log WHERE created_at >= ?", [since])
    : [{ cost: 0 }];
  const bought = active.reduce((s, p) => s + Number(p.amount_usd), 0);
  const left = active.length ? bought - Number(used.cost) : null;

  const nextExpiry = active.map((p) => p.expires_on && toDate(p.expires_on)).filter(Boolean).sort()[0] || null;
  const daysToExpiry = nextExpiry ? Math.ceil((new Date(nextExpiry) - new Date(today)) / 864e5) : null;

  const months = await query(
    `SELECT DATE_FORMAT(created_at, '%Y-%m') AS month, COUNT(*) AS calls,
            SUM(input_tokens + cache_write_tokens + cache_read_tokens) AS input_tokens,
            SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd
       FROM ai_usage_log WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 MONTH)
      GROUP BY month ORDER BY month DESC`,
  );
  const thisMonth = new Date().toISOString().slice(0, 7);
  const byFeature = await query(
    `SELECT feature, model, COUNT(*) AS calls, SUM(input_tokens + cache_write_tokens + cache_read_tokens) AS input_tokens,
            SUM(output_tokens) AS output_tokens, SUM(cost_usd) AS cost_usd
       FROM ai_usage_log WHERE DATE_FORMAT(created_at, '%Y-%m') = ?
      GROUP BY feature, model ORDER BY cost_usd DESC`,
    [thisMonth],
  );
  const [perEmail] = await query(
    `SELECT COUNT(*) AS calls, AVG(cost_usd) AS avg_cost FROM ai_usage_log
      WHERE feature = 'email_intake' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`,
  );

  const warnings = [];
  if (!purchases.length) warnings.push("No credits entered yet: add the credits you bought in Quotation Settings → AI credits.");
  else if (!active.length) warnings.push("All the credits entered have expired.");
  if (left !== null && left < LOW_LEFT_USD) warnings.push(`Credits are low: about $${round(left)} left.`);
  if (daysToExpiry !== null && daysToExpiry <= EXPIRY_WARN_DAYS) warnings.push(`Credits expire in ${daysToExpiry} day(s) (${nextExpiry}).`);

  const monthRow = months.find((m) => m.month === thisMonth);
  return {
    credits: {
      bought: round(bought),
      used: round(used.cost),
      left: round(left),
      since,
      next_expiry: nextExpiry,
      days_to_expiry: daysToExpiry,
    },
    this_month: monthRow
      ? { ...monthRow, input_tokens: Number(monthRow.input_tokens), output_tokens: Number(monthRow.output_tokens), cost_usd: round(monthRow.cost_usd, 4) }
      : { month: thisMonth, calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 },
    months: months.map((m) => ({ ...m, input_tokens: Number(m.input_tokens), output_tokens: Number(m.output_tokens), cost_usd: round(m.cost_usd, 4) })),
    by_feature: byFeature.map((f) => ({ ...f, label: FEATURES[f.feature] || f.feature, input_tokens: Number(f.input_tokens), output_tokens: Number(f.output_tokens), cost_usd: round(f.cost_usd, 4) })),
    per_email_30d: { calls: perEmail.calls, avg_cost_usd: round(perEmail.avg_cost, 4) },
    purchases,
    warnings,
    note: "Estimated from the tokens Lab Bee logged and list prices. The Claude Console shows the exact balance.",
  };
};

// "2026-11-24" from a DATE column (mysql2 returns a Date in local time)
function toDate(v) {
  if (!v) return null;
  if (typeof v === "string") return v.slice(0, 10);
  const d = new Date(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const fail = (status, message) => Object.assign(new Error(message), { status });

/** Add credits bought. body: {amount_usd, purchased_on, expires_on?, note?} */
const addPurchase = async (body, userId) => {
  await createTables();
  const amount = Number(body.amount_usd);
  if (!(amount > 0) || amount > 100000) throw fail(400, "Enter the amount in USD");
  const purchased = toDate(body.purchased_on);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchased || "")) throw fail(400, "Enter the purchase date");
  const expires = body.expires_on ? toDate(body.expires_on) : null;
  if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expires) || expires < purchased)) throw fail(400, "The expiry date must be after the purchase date");
  const res = await query("INSERT INTO ai_credit_purchases SET ?", [
    { amount_usd: amount, purchased_on: purchased, expires_on: expires, note: String(body.note || "").slice(0, 255) || null, added_by: userId },
  ]);
  return { id: res.insertId };
};

const deletePurchase = async (id) => {
  await createTables();
  const res = await query("DELETE FROM ai_credit_purchases WHERE id = ?", [id]);
  if (!res.affectedRows) throw fail(404, "Not found");
};

module.exports = { logUsage, costOf, summary, addPurchase, deletePurchase, createTables, FEATURES };
