// Reads the tests of new enquiries with the AI in the background, one enquiry at a
// time, so they are ready when a tester opens the enquiry. Nobody has to start it.
//
// Confidential enquiries are skipped until staff release them. When the AI computer is
// off, the enquiry is tried again later; "Read with AI" in the enquiry always works too.

const { db } = require("../../db");
const { isOffline } = require("../intake/localAi");

const query = (sql, params) => db.promise().query(sql, params).then(([rows]) => rows);

const RETRY_MINUTES = 15;
const MAX_TRIES = 48; // half a day

const waiting = new Map(); // request id -> how often it was tried
let running = false;
let current = null;

/** Read the unread tests of this enquiry as soon as the AI is free */
function readSoon(requestId, tries = 0) {
  if (!waiting.has(requestId)) waiting.set(requestId, tries);
  if (!running) run();
}

async function run() {
  running = true;
  while (waiting.size) {
    const [id, tries] = waiting.entries().next().value;
    // Taken off the list first: tests added while it is read put it on again
    waiting.delete(id);
    current = id;
    try {
      await readOne(id);
    } catch (err) {
      if (isOffline(err) && tries < MAX_TRIES) {
        if (!tries) console.error(`[tests] enquiry ${id}: the AI is off, trying again every ${RETRY_MINUTES} min`);
        setTimeout(() => readSoon(id, tries + 1), RETRY_MINUTES * 60 * 1000).unref();
      } else console.error(`[tests] enquiry ${id} not read:`, err.message);
    }
    current = null;
  }
  running = false;
}

async function readOne(requestId) {
  const { readValues, aiAllowedFor } = require("./testLines"); // loaded here: they use each other
  const workflow = require("./workflow");
  const [request] = await query("SELECT * FROM feasibility_requests WHERE id = ?", [requestId]);
  if (!request || !workflow.OPEN_STAGES.includes(request.stage) || !aiAllowedFor(request)) return;
  await readValues(requestId);
  await workflow.refreshDepartments(requestId);
}

const RESUME_DAYS = 3;

/** After a server start: enquiries of the last days that were still waiting to be read (not the old backlog) */
async function resumeReading() {
  const workflow = require("./workflow");
  const rows = await query(
    `SELECT DISTINCT r.id FROM feasibility_requests r JOIN feasibility_request_tests t ON t.request_id = r.id
     WHERE t.values_source IS NULL AND r.stage IN (?) AND r.created_at >= NOW() - INTERVAL ? DAY ORDER BY r.id DESC`,
    [workflow.OPEN_STAGES, RESUME_DAYS],
  );
  for (const r of rows) readSoon(r.id);
}

module.exports = { resumeReading, readSoon, isWaiting: (requestId) => waiting.has(requestId) || current === requestId };
