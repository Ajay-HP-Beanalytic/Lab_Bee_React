// Reads an email with the local open-weight model (llama-server on this server,
// Backend/assistant), with the same instructions and output schema as the Claude
// email intake (emailIntakeAgent.js), so the two answers can be compared.
// Used only by the comparison page; nothing is written to the enquiries.
//
// Differences from Claude: text only (scanned PDFs and images are not read) and
// a smaller context, so long emails are cut to fit (the result says so).
//
//   LOCAL_LLM_URL  llama-server address (default http://127.0.0.1:8081)

const OpenAI = require("openai");
const { SYSTEM_PROMPT, ANALYSIS_SCHEMA, renderEmail, flatten, emptyToNull } = require("./emailIntakeAgent");
const { attachmentTexts } = require("./attachmentContent");
const { normalizeEut } = require("./normalize");

const LLM_URL = (process.env.LOCAL_LLM_URL || "http://127.0.0.1:8081").replace(/\/$/, "");
const MAX_ANSWER_TOKENS = 3000;
const SAFETY_TOKENS = 200;

const llm = () => new OpenAI({ baseURL: `${LLM_URL}/v1`, apiKey: "local", timeout: 20 * 60 * 1000, maxRetries: 0 });

const getJson = async (path, body) => {
  const res = await fetch(`${LLM_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
};

// Model name and context size the server was started with (-c)
const serverInfo = async () => {
  const [models, props] = await Promise.all([getJson("/v1/models"), getJson("/props").catch(() => ({}))]);
  const id = models?.data?.[0]?.id || "local model";
  const nCtx = props?.default_generation_settings?.n_ctx || props?.n_ctx || 4096;
  return { model: id.split(/[\\/]/).pop().replace(/\.gguf$/i, ""), nCtx };
};

const countTokens = async (text) => (await getJson("/tokenize", { content: text })).tokens.length;

//Analyse one email bundle (same shape as analyzeEmail) with the local model.
//Returns { model, result, seconds, usage:{prompt_tokens, completion_tokens}, notes[], truncated }
const analyzeEmailLocal = async (bundle) => {
  const { model, nCtx } = await serverInfo();
  const { attachments } = flatten(bundle);
  const { texts, notes } = await attachmentTexts(attachments);

  let userText = [
    renderEmail(bundle),
    ...texts.map((t) => `\n===== Attachment: ${t.name} =====\n${t.text}`),
    ...notes.filter((n) => /NOT READ/.test(n)).map((n) => `\nNote: attachment ${n}`),
  ].join("\n");

  // Fit the context: system prompt + schema + email + answer
  const budget = nCtx - MAX_ANSWER_TOKENS - SAFETY_TOKENS - (await countTokens(SYSTEM_PROMPT + JSON.stringify(ANALYSIS_SCHEMA)));
  if (budget < 500) throw new Error(`The local model's context (${nCtx} tokens) is too small for email reading. Start llama-server with -c 16384 or more.`);
  let truncated = false;
  for (let i = 0; i < 4; i++) {
    const n = await countTokens(userText);
    if (n <= budget) break;
    truncated = true;
    userText = `${userText.slice(0, Math.floor((userText.length * budget) / n * 0.95))}\n[...cut to fit the local model's context]`;
  }

  const started = Date.now();
  const response = await llm().chat.completions.create({
    model,
    messages: [
      { role: "system", content: `${SYSTEM_PROMPT}\n\nAnswer with JSON only.` },
      { role: "user", content: userText },
    ],
    max_tokens: MAX_ANSWER_TOKENS,
    temperature: 0.1,
    response_format: { type: "json_schema", json_schema: { name: "email_analysis", schema: ANALYSIS_SCHEMA, strict: true } },
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  const choice = response.choices?.[0];
  const text = choice?.message?.content || "";
  if (choice?.finish_reason === "length") throw new Error(`The answer was cut off at ${MAX_ANSWER_TOKENS} tokens (${seconds}s)`);

  let result;
  try {
    result = emptyToNull(JSON.parse(text));
  } catch {
    throw new Error(`The local model did not return valid JSON (${seconds}s): ${text.slice(0, 200)}`);
  }
  if (!result || typeof result !== "object" || Array.isArray(result))
    throw new Error(`The local model did not return a JSON object (${seconds}s): ${text.slice(0, 200)}`);
  result.eut_items = (result.eut_items || []).map(normalizeEut);
  return {
    model,
    result,
    seconds,
    usage: { prompt_tokens: response.usage?.prompt_tokens ?? null, completion_tokens: response.usage?.completion_tokens ?? null },
    notes: [...notes, ...(truncated ? ["Email cut to fit the local model's context"] : [])],
    truncated,
  };
};

module.exports = { analyzeEmailLocal, serverInfo };
