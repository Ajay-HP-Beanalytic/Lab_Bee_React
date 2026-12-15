// Ask Lab Bee (beta): a simple chat with the open-weight model that runs on our
// own server (llama.cpp's llama-server, see LOCAL_LLM_STEP1_SERVER.md).
//
// Browser → this API → LOCAL_LLM_URL (127.0.0.1:8081 by default) → back. Nothing
// is sent outside the server, and nothing is saved: the chat lives in the open
// page only, and the questions / answers are not written to MySQL or the logs.
//
// Who: anyone given the "Ask Lab Bee (beta)" menu (key "assistant") in Users &
// Access. Administration always has it; nobody else does until it is given.
//
// The model does not see any Lab Bee data yet (no emails, documents or records).

const OpenAI = require("openai");
const { accessOf } = require("../access/accessControl");

const LLM_URL = String(process.env.LOCAL_LLM_URL || "http://127.0.0.1:8081").replace(/\/+$/, "");
const MENU_KEY = "assistant";

// The model reads at most 4,096 tokens (question + history + answer), so the
// history sent is cut to about 2,500 tokens and the answer to 1,000.
const MAX_MESSAGE_CHARS = 6000;
const MAX_HISTORY_CHARS = 9000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_ANSWER_TOKENS = 1000;
// The model answers one question at a time; the others wait in line
const MAX_WAITING = 3;

const SYSTEM_PROMPT = [
  "You are \"Ask Lab Bee\", a helpful assistant for the staff of an environmental (TS1) and EMI/EMC (TS2) test laboratory.",
  "You run on the lab's own server. You can explain test methods and standards in general terms, help write and improve emails and text, summarise or reorganise text the user pastes, and answer general questions.",
  "You cannot see Lab Bee's records, emails, documents, quotes or job cards. If the user asks about a specific customer, enquiry, quote, job card or report, say that you can't see Lab Bee data yet and answer only from what the user wrote.",
  "If you are not sure about a fact (for example an exact clause, value or duration in a standard), say so and suggest checking the standard. Never invent numbers or clause references.",
  "Answer clearly and briefly. Use short paragraphs or bullet lists. Answer in English unless the user writes in another language.",
].join(" ");

const fail = (status, message) => Object.assign(new Error(message), { status });

let client = null;
const llm = () =>
  (client ||= new OpenAI({ baseURL: `${LLM_URL}/v1`, apiKey: "local", timeout: 5 * 60 * 1000, maxRetries: 0 }));

// The name of the model llama-server has loaded (asked again after a minute,
// so a model change on the server is picked up without restarting Lab Bee)
let model = { id: "", at: 0 };
async function currentModel(timeout = 4000) {
  if (model.id && Date.now() - model.at < 60 * 1000) return model.id;
  const list = await llm().models.list({ timeout });
  model = { id: list.data?.[0]?.id || "local", at: Date.now() };
  return model.id;
}
const shortName = (id) => String(id || "").replace(/^.*[\\/]/, "").replace(/\.gguf$/i, "");

async function who(req) {
  const access = await accessOf(req.session?.user_id);
  if (!access) throw fail(401, "Please log in again");
  if (!access.menus.includes(MENU_KEY)) throw fail(403, "You don't have access to Ask Lab Bee");
  return access;
}

// The last messages of the chat, as the model expects them, within the limits above
function cleanMessages(list) {
  if (!Array.isArray(list) || !list.length) throw fail(400, "Type a question first");
  const msgs = list
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.trim() }))
    .filter((m) => m.content)
    .slice(-MAX_HISTORY_MESSAGES);
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== "user") throw fail(400, "Type a question first");
  if (last.content.length > MAX_MESSAGE_CHARS)
    throw fail(400, `The message is too long for the model (${last.content.length.toLocaleString()} characters, at most ${MAX_MESSAGE_CHARS.toLocaleString()})`);
  // Older messages are dropped (and long old answers shortened) until it fits
  let total = msgs.reduce((s, m) => s + m.content.length, 0);
  while (total > MAX_HISTORY_CHARS && msgs.length > 1) total -= msgs.shift().content.length;
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  return msgs;
}

// Is the model up, and which one is it?
async function status(req) {
  await who(req);
  try {
    model.at = 0; // always ask the server here
    return { online: true, model: shortName(await currentModel()) };
  } catch {
    return { online: false, model: "" };
  }
}

const busyUsers = new Set();
let waiting = 0;

// The answer is sent as plain text, piece by piece, as the model writes it
async function chat(req, res) {
  const access = await who(req);
  const messages = cleanMessages(req.body?.messages);
  const userId = access.user.id;
  if (busyUsers.has(userId)) throw fail(429, "Wait for the previous answer to finish (or press Stop)");
  if (waiting >= MAX_WAITING) throw fail(429, "Ask Lab Bee is busy answering others. Please try again in a minute.");

  busyUsers.add(userId);
  waiting += 1;
  const stop = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) stop.abort(); // the user pressed Stop or left the page: the model stops too
  });

  try {
    let stream;
    try {
      stream = await llm().chat.completions.create(
        {
          model: await currentModel(),
          messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
          stream: true,
          max_tokens: MAX_ANSWER_TOKENS,
          temperature: 0.6,
          top_p: 0.95,
        },
        { signal: stop.signal },
      );
    } catch (err) {
      if (stop.signal.aborted) return;
      console.error("Ask Lab Bee: model not reachable:", err.message);
      throw fail(503, "Ask Lab Bee is offline at the moment (the model on the server is not running). Please tell Administration.");
    }

    res.status(200);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no"); // nginx: pass each piece on at once
    res.flushHeaders();

    let cut = false;
    try {
      for await (const part of stream) {
        const text = part.choices?.[0]?.delta?.content;
        if (text) res.write(text);
        if (part.choices?.[0]?.finish_reason === "length") cut = true;
      }
      if (cut) res.write("\n\n_(The answer was cut short because it reached the length limit. Ask me to continue.)_");
    } catch (err) {
      if (!stop.signal.aborted) {
        console.error("Ask Lab Bee: answer stopped:", err.message);
        res.write("\n\n_(The answer stopped because of a problem with the model. Please try again.)_");
      }
    }
    res.end();
  } finally {
    busyUsers.delete(userId);
    waiting -= 1;
  }
}

const handle = (fn, json = true) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (json) res.json(out);
  } catch (err) {
    if (!err.status) console.error("Ask Lab Bee error:", err);
    if (!res.headersSent) res.status(err.status || 500).json({ error: err.status ? err.message : "Something went wrong with Ask Lab Bee" });
    else if (!res.writableEnded) res.end();
  }
};

function assistantAPIs(app) {
  app.get("/api/assistant/status", handle(status));
  app.post("/api/assistant/chat", handle(chat, false));
}

module.exports = { assistantAPIs, cleanMessages, MENU_KEY };
