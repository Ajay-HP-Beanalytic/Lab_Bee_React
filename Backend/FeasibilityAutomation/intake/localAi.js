// The lab's own AI model: llama-server on the GPU PC (or on the Lab Bee server).
// See LOCAL_LLM_LAPTOP_GUIDE.md. Text goes only to LOCAL_LLM_URL.
//
//   AI_PROVIDER    "local" (default) or "claude". With "local", nothing is ever
//                  sent to Claude: claudeClient.js refuses to create a client.
//   LOCAL_LLM_URL  llama-server address (default http://127.0.0.1:8081)

const OpenAI = require("openai");

const LLM_URL = (process.env.LOCAL_LLM_URL || "http://127.0.0.1:8081").replace(/\/+$/, "");
const SAFETY_TOKENS = 200; // chat format around the messages

const isLocalAi = () => String(process.env.AI_PROVIDER || "local").trim().toLowerCase() !== "claude";

// The model is switched off or not reachable: callers may try again later
const offline = () =>
  Object.assign(new Error("The local AI is offline (GPU PC switched off, asleep or not reachable). Try again when it is on."), {
    code: "AI_OFFLINE",
    status: 503,
  });
const isOffline = (err) => err?.code === "AI_OFFLINE";

const llm = () => new OpenAI({ baseURL: `${LLM_URL}/v1`, apiKey: "local", timeout: 10 * 60 * 1000, maxRetries: 0 });

const getJson = async (path, body) => {
  let res;
  try {
    res = await fetch(`${LLM_URL}${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw offline();
  }
  if (res.status === 503) throw offline(); // still loading the model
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

// llama-server uses a schema only to force the shape of the answer: the model
// never sees the field descriptions, so they are written in the prompt too.
// Compact JSON: indentation would use up the answer tokens.
const withSchema = (system, schema) =>
  `${system}\n\nAnswer with JSON only, compact, on one line, without indentation or line breaks.\nJSON schema of the answer, with the meaning of each field:\n${JSON.stringify(schema)}`;

/**
 * One question with a JSON answer. `system` is the full prompt (see withSchema).
 * @returns {{text: string, finish: string, usage: {input_tokens, output_tokens}}}
 */
const askJson = async ({ model, system, user, schema, name = "answer", maxTokens }) => {
  let response;
  try {
    response = await llm().chat.completions.create({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      max_tokens: maxTokens,
      temperature: 0.1,
      response_format: { type: "json_schema", json_schema: { name, schema, strict: true } },
    });
  } catch (err) {
    if (err instanceof OpenAI.APIConnectionError || err?.status === 503) throw offline();
    throw err;
  }
  const choice = response.choices?.[0];
  return {
    text: choice?.message?.content || "",
    finish: choice?.finish_reason,
    usage: { input_tokens: response.usage?.prompt_tokens ?? null, output_tokens: response.usage?.completion_tokens ?? null },
  };
};

// ---- Same calls as the Claude client, for the features that ask for JSON from text ----
const textOf = (content) => {
  if (typeof content === "string") return content;
  return (content || [])
    .map((b) => {
      if (b.type !== "text") throw new Error("The local AI reads text only");
      return b.text;
    })
    .join("\n\n");
};

const localMessages = (feature) => {
  const create = async (body) => {
    const { model, nCtx } = await serverInfo();
    const schema = body.output_config?.format?.schema;
    if (!schema) throw new Error("The local AI is used for JSON answers only");
    const system = withSchema(textOf(body.system || ""), schema);
    const user = body.messages.map((m) => textOf(m.content)).join("\n\n");
    const room = nCtx - SAFETY_TOKENS - (await countTokens(`${system}\n${user}`));
    if (room < 500) throw Object.assign(new Error("This is too long for the local AI to read in one go"), { status: 413 });
    const out = await askJson({ model, system, user, schema, name: feature, maxTokens: Math.min(body.max_tokens || room, room) });
    return {
      model,
      content: [{ type: "text", text: out.text }],
      stop_reason: out.finish === "length" ? "max_tokens" : "end_turn",
      usage: out.usage,
    };
  };
  return {
    messages: {
      create,
      stream: (body) => {
        const p = create(body);
        p.catch(() => {}); // reported by finalMessage()
        return { finalMessage: () => p };
      },
    },
  };
};

module.exports = { isLocalAi, isOffline, serverInfo, countTokens, withSchema, askJson, localMessages, SAFETY_TOKENS };
