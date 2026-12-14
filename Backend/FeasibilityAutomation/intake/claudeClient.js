//Shared AI client for the feasibility automation (email intake, test lines,
//customer details, scope classification).
//
//AI_PROVIDER=local (default): everything goes to the lab's own model (localAi.js)
//and no Claude client can be created, so nothing leaves the lab.
//AI_PROVIDER=claude: Claude. CLAUDE_PROVIDER=anthropic | foundry. Without it, Foundry is
//used when its key is set.
const Anthropic = require("@anthropic-ai/sdk");
const { AnthropicFoundry } = require("@anthropic-ai/foundry-sdk");
const { isLocalAi, localMessages } = require("./localAi");

let client = null;
const getClient = () => {
  if (isLocalAi()) throw new Error("Claude is switched off (AI_PROVIDER is local)");
  if (client) return client;
  const provider =
    process.env.CLAUDE_PROVIDER ||
    (process.env.ANTHROPIC_FOUNDRY_API_KEY ? "foundry" : "anthropic");

  if (provider === "foundry") {
    if (!process.env.ANTHROPIC_FOUNDRY_API_KEY) {
      throw new Error("CLAUDE_PROVIDER=foundry but ANTHROPIC_FOUNDRY_API_KEY is not set");
    }
    client = new AnthropicFoundry({
      apiKey: process.env.ANTHROPIC_FOUNDRY_API_KEY,
      ...(process.env.ANTHROPIC_FOUNDRY_BASE_URL
        ? { baseURL: process.env.ANTHROPIC_FOUNDRY_BASE_URL }
        : { resource: process.env.ANTHROPIC_FOUNDRY_RESOURCE }),
    });
  } else if (process.env.ANTHROPIC_API_KEY) {
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  } else {
    throw new Error(
      "Set ANTHROPIC_FOUNDRY_API_KEY + ANTHROPIC_FOUNDRY_RESOURCE (Microsoft Foundry) or ANTHROPIC_API_KEY (Claude API)",
    );
  }
  return client;
};

// Client for one Lab Bee feature (aiUsage.js FEATURES): messages.create and
// messages.stream as in the SDK, and the tokens of every answer are logged.
const forFeature = (feature) => {
  if (isLocalAi()) return localMessages(feature);
  const { logUsage } = require("./aiUsage");
  const c = getClient();
  return {
    messages: {
      create: (body, options) => {
        const p = c.messages.create(body, options);
        p.then((r) => logUsage(feature, body.model, r?.usage)).catch(() => {});
        return p;
      },
      stream: (body, options) => {
        const s = c.messages.stream(body, options);
        s.finalMessage().then((r) => logUsage(feature, body.model, r?.usage)).catch(() => {});
        return s;
      },
    },
  };
};

module.exports = { getClient, forFeature };
