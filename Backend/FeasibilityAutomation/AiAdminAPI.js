// Administration-only AI pages:
//  - Claude usage, cost and credits (Enquiry Dashboard card, Quotation Settings)
//  - Claude vs local model comparison on stored emails (temporary review page)
//
// Comparison runs never change the enquiries or inbound_emails: results go to
// ai_model_comparisons. Confidential emails are never read here (the same local
// checks as the email intake decide; staff-released ones are left out too).

const { db } = require("../db");
const access = require("../access/accessControl");
const aiUsage = require("./intake/aiUsage");
const { analyzeEmail } = require("./intake/emailIntakeAgent");
const { analyzeEmailLocal } = require("./intake/localIntakeAgent");
const { serverInfo, isLocalAi } = require("./intake/localAi");
const { fetchBundle } = require("./intake/intakeService");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);
const fail = (status, message) => Object.assign(new Error(message), { status });

let tableReady = null;
const createTable = () => {
  tableReady =
    tableReady ||
    query(`
      CREATE TABLE IF NOT EXISTS ai_model_comparisons (
        id            INT NOT NULL AUTO_INCREMENT,
        email_id      INT NOT NULL,
        engine        VARCHAR(10) NOT NULL,          -- 'claude' or 'local'
        model         VARCHAR(100) DEFAULT NULL,
        status        VARCHAR(10) NOT NULL,          -- 'running', 'done', 'error'
        result        JSON DEFAULT NULL,
        seconds       INT DEFAULT NULL,
        input_tokens  INT DEFAULT NULL,
        output_tokens INT DEFAULT NULL,
        cost_usd      DECIMAL(10,6) DEFAULT NULL,
        notes         JSON DEFAULT NULL,
        error         TEXT DEFAULT NULL,
        verdict       VARCHAR(20) DEFAULT NULL,      -- reviewer: 'good', 'partly', 'wrong'
        verdict_note  VARCHAR(1000) DEFAULT NULL,
        created_by    INT DEFAULT NULL,
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        finished_at   DATETIME DEFAULT NULL,
        PRIMARY KEY(id),
        KEY idx_aimc_email (email_id)
      )`).catch((err) => {
      tableReady = null;
      throw err;
    });
  return tableReady;
};

const VERDICTS = ["good", "partly", "wrong"];
// A positive whole-number id from the URL, or 400
const idOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw fail(400, "Invalid id");
  return n;
};
let localBusy = false; // one local run at a time (it uses the server's CPU for minutes)

// Mark runs left 'running' by a restart as failed
const cleanStale = () =>
  query(
    "UPDATE ai_model_comparisons SET status = 'error', error = 'Stopped (server restarted)' WHERE status = 'running' AND created_at < NOW() - INTERVAL 30 MINUTE",
  );

const emailFor = async (emailId) => {
  const [mail] = await query(
    `SELECT ie.id, ie.subject, ie.from_name, ie.from_address, ie.received_at, ie.classification, ie.extracted,
            ie.model, ie.input_tokens, ie.output_tokens, ie.attachment_names, ie.attachment_notes,
            ie.graph_message_id, ie.mailbox, ie.request_id, ie.ai_released_by
       FROM inbound_emails ie WHERE ie.id = ? AND ie.decision = 'analysed' AND ie.model LIKE 'claude%'`,
    [emailId],
  );
  if (!mail) throw fail(404, "Email not found, or it was not read by the AI (confidential and internal mails are not compared)");
  if (mail.ai_released_by) throw fail(409, "This email was confidential (sent to the AI by staff); it is not used for comparisons");
  return mail;
};

// Start a run in the background; the page polls GET /api/ai/compare/:emailId
const startRun = async (emailId, engine, userId) => {
  await createTable();
  const mail = await emailFor(emailId);
  let runId;
  if (engine === "local") {
    // Take the lock before any await, so two quick clicks cannot both start a run
    if (localBusy) throw fail(429, "The local model is already reading another email. Wait for it to finish.");
    localBusy = true;
  }
  try {
    if (engine === "local") {
      await serverInfo().catch(() => {
        throw fail(503, "The local AI is offline (GPU PC switched off, asleep or not reachable)");
      });
    }
    const res = await query("INSERT INTO ai_model_comparisons SET ?", [{ email_id: mail.id, engine, status: "running", created_by: userId }]);
    runId = res.insertId;
  } catch (err) {
    if (engine === "local") localBusy = false;
    throw err;
  }

  (async () => {
    try {
      const { bundle } = await fetchBundle(mail.graph_message_id, mail.mailbox || undefined);
      // Same local checks as the intake: never send a confidential mail
      const check = await analyzeEmail(bundle, { useAi: false });
      if (check.decision !== "would_send_to_ai") throw new Error(`Not read: ${check.decision} (${(check.reasons || []).join("; ")})`);

      let row;
      if (engine === "claude") {
        const started = Date.now();
        const out = await analyzeEmail(bundle);
        const u = out.usage || {};
        row = {
          model: out.model,
          result: JSON.stringify(out.result),
          seconds: Math.round((Date.now() - started) / 1000),
          input_tokens: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
          output_tokens: u.output_tokens ?? null,
          cost_usd: aiUsage.costOf(out.model, u),
          notes: JSON.stringify(out.attachmentNotes || []),
        };
      } else {
        const out = await analyzeEmailLocal(bundle);
        row = {
          model: out.model,
          result: JSON.stringify(out.result),
          seconds: out.seconds,
          input_tokens: out.usage.input_tokens,
          output_tokens: out.usage.output_tokens,
          cost_usd: 0,
          notes: JSON.stringify(out.notes),
        };
      }
      await query("UPDATE ai_model_comparisons SET ?, status = 'done', finished_at = NOW() WHERE id = ?", [row, runId]);
    } catch (err) {
      console.error(`AI comparison run ${runId} (${engine}) failed:`, err.message);
      await query("UPDATE ai_model_comparisons SET status = 'error', error = ?, finished_at = NOW() WHERE id = ?", [
        String(err.message || err).slice(0, 2000),
        runId,
      ]).catch(() => {});
    } finally {
      if (engine === "local") localBusy = false;
    }
  })();

  return { run_id: runId };
};

const parse = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const aiAdminAPIs = (app) => {
  createTable().catch((err) => console.error("Error creating ai_model_comparisons table", err.message));
  aiUsage.createTables().catch((err) => console.error("Error creating AI usage tables", err.message));

  // Administration only
  const admin = (fn) => async (req, res) => {
    try {
      const me = await access.accessOf(req.session?.user_id);
      if (!me) return res.status(401).json({ error: "Not logged in" });
      if (!me.isAdmin) return res.status(403).json({ error: "Only Administration can open this" });
      res.json(await fn(req, me));
    } catch (err) {
      if (!err.status) console.error("AI admin API error:", err);
      // Internal errors (e.g. SQL) are logged, not shown in the browser
      res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong. Please try again." });
    }
  };

  // ---- Usage, cost and credits ----
  app.get("/api/ai/usage", admin(() => aiUsage.summary()));
  app.post("/api/ai/credits", admin((req, me) => aiUsage.addPurchase(req.body || {}, me.user.id)));
  app.delete(
    "/api/ai/credits/:id",
    admin(async (req) => {
      await aiUsage.deletePurchase(idOf(req.params.id));
      return { success: true };
    }),
  );

  // ---- Claude vs local model ----
  // Emails the AI read (not confidential), newest first, with their comparison runs
  app.get(
    "/api/ai/compare/emails",
    admin(async (req) => {
      await createTable();
      await cleanStale();
      const search = String(req.query.search || "").trim();
      const where = search ? "AND (ie.subject LIKE ? OR ie.from_address LIKE ? OR ie.from_name LIKE ?)" : "";
      const like = `%${search}%`;
      const rows = await query(
        `SELECT ie.id, ie.subject, ie.from_name, ie.from_address, ie.received_at, ie.classification,
                (SELECT COUNT(*) FROM ai_model_comparisons c WHERE c.email_id = ie.id AND c.engine = 'local' AND c.status = 'done') AS local_runs,
                (SELECT c.verdict FROM ai_model_comparisons c WHERE c.email_id = ie.id AND c.engine = 'local' AND c.verdict IS NOT NULL ORDER BY c.id DESC LIMIT 1) AS local_verdict
           FROM inbound_emails ie
          WHERE ie.decision = 'analysed' AND ie.model LIKE 'claude%' AND ie.ai_released_by IS NULL ${where}
          ORDER BY ie.received_at DESC LIMIT 200`,
        search ? [like, like, like] : [],
      );
      const [scores] = await query(
        `SELECT SUM(verdict = 'good') AS good, SUM(verdict = 'partly') AS partly, SUM(verdict = 'wrong') AS wrong,
                AVG(CASE WHEN status = 'done' THEN seconds END) AS avg_seconds
           FROM ai_model_comparisons WHERE engine = 'local'`,
      );
      const local = await serverInfo().then((s) => ({ online: true, ...s })).catch(() => ({ online: false }));
      return { emails: rows, local_scores: scores, local: { ...local, busy: localBusy }, claude_enabled: !isLocalAi() };
    }),
  );

  app.get(
    "/api/ai/compare/:emailId",
    admin(async (req) => {
      await createTable();
      await cleanStale();
      const mail = await emailFor(idOf(req.params.emailId));
      const runs = await query("SELECT * FROM ai_model_comparisons WHERE email_id = ? ORDER BY id DESC", [mail.id]);
      return {
        email: {
          id: mail.id,
          subject: mail.subject,
          from_name: mail.from_name,
          from_address: mail.from_address,
          received_at: mail.received_at,
          request_id: mail.request_id,
          attachment_names: parse(mail.attachment_names) || [],
        },
        // What the email intake stored when the mail came in
        stored: {
          model: mail.model,
          classification: mail.classification,
          result: parse(mail.extracted),
          input_tokens: mail.input_tokens,
          output_tokens: mail.output_tokens,
          notes: parse(mail.attachment_notes) || [],
        },
        runs: runs.map((r) => ({ ...r, result: parse(r.result), notes: parse(r.notes) || [] })),
        local_busy: localBusy,
      };
    }),
  );

  app.post(
    "/api/ai/compare/:emailId/run",
    admin((req, me) => {
      const engine = req.body?.engine;
      if (!["claude", "local"].includes(engine)) throw fail(400, "engine must be claude or local");
      if (engine === "claude" && isLocalAi()) throw fail(409, "Claude is switched off: Lab Bee uses only the local AI");
      return startRun(idOf(req.params.emailId), engine, me.user.id);
    }),
  );

  app.post(
    "/api/ai/compare/runs/:runId/verdict",
    admin(async (req) => {
      const verdict = req.body?.verdict || null;
      if (verdict && !VERDICTS.includes(verdict)) throw fail(400, "verdict must be good, partly or wrong");
      const res = await query("UPDATE ai_model_comparisons SET verdict = ?, verdict_note = ? WHERE id = ? AND status = 'done'", [
        verdict,
        String(req.body?.note || "").slice(0, 1000) || null,
        idOf(req.params.runId),
      ]);
      if (!res.affectedRows) throw fail(404, "Run not found");
      return { success: true };
    }),
  );
};

module.exports = { aiAdminAPIs };
