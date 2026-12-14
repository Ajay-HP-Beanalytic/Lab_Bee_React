// Reads an email with the lab's own AI model (localAi.js), with the same output
// schema as the Claude email intake (emailIntakeAgent.js). Used for the email
// intake when AI_PROVIDER is "local", and by the Claude vs local comparison.
//
// Differences from Claude: text only (scanned PDFs and images are not read) and
// a smaller context, so very long emails are cut to fit (the notes say so). A
// small model makes more mistakes, so it gets extra rules, and values that are
// not in the email are removed here (checkAgainstText).

const { SYSTEM_PROMPT, ANALYSIS_SCHEMA, FREE_MAIL_DOMAINS, renderEmail, flatten, emptyToNull } = require("./emailIntakeAgent");
const { attachmentTexts } = require("./attachmentContent");
const { normalizeEut } = require("./normalize");
const { serverInfo, countTokens, withSchema, askJson, SAFETY_TOKENS } = require("./localAi");

// Always kept free for the answer; the answer may also use whatever the email
// leaves of the context (an enquiry with 40 tests needs about 5,000 tokens)
const MIN_ANSWER_TOKENS = 3000;

// Step 1: sort the mail. A question of its own, and the reason comes before the
// class: asked for everything at once, the model chose the class first and then
// wrote a reason that contradicted it (real enquiries came back as not_rfq).
const CLASSES = {
  tender_notice: "a tender / bid notice from a procurement portal, usually with a bid number and closing date",
  po_or_approval: "a purchase order, work order or acceptance of our quotation",
  slot_request: "asks to book, confirm or check a testing slot or testing dates, without a purchase order",
  new_enquiry: "wants testing, measurement or analysis done by the lab, or its price, feasibility or availability, and this is the first mail about it",
  service_enquiry: "wants only reliability engineering (MTBF, FMEA, FTA...), software (ItemSoft, FRACAS) or training, with no testing: a price, proposal, demo or details",
  enquiry_followup: "adds information to, or asks about, an enquiry or quotation already under discussion with the lab",
  internal_discussion: "lab staff writing to each other",
  not_rfq: "anything else: a company selling its own products or services to the lab, invoices and payments, support for something already bought, test reports and running jobs, visits, newsletters, spam",
};
const CLASSIFY_PROMPT = `You sort the emails that reach the sales mailbox of BE Analytic Solutions, a testing laboratory (environmental, mechanical and EMI/EMC tests; also reliability engineering, reliability software and training).

First write what the sender wants, then choose the class that fits it:
${Object.entries(CLASSES).map(([k, v]) => `- ${k}: ${v}.`).join("\n")}

Rules:
- Read the subject too: some customers write the request only there.
- A short or incomplete request is still an enquiry. Missing details never make it not_rfq.
- Measurements or analysis on the customer's site (for example vibration in a building) are testing.
- If you cannot decide between not_rfq and an enquiry, choose the enquiry: a missed customer is worse than an extra mail to check.
- Who is buying? If the sender wants to sell something to the lab, it is not_rfq.`;
const CLASSIFY_SCHEMA = {
  type: "object",
  properties: {
    sender_wants: { type: "string", description: "What the sender wants from the lab, in one sentence." },
    classification_reason: { type: "string", description: "Which class fits that, and why, in one sentence." },
    classification: { type: "string", enum: Object.keys(CLASSES) },
  },
  required: ["sender_wants", "classification_reason", "classification"],
  additionalProperties: false,
};
const CLASSIFY_MAIL_CHARS = 8000;
const CLASSIFY_ATTACHMENT_CHARS = 1500;
const NO_DETAILS = ["not_rfq", "internal_discussion"]; // nothing to extract

const classify = async (model, bundle, texts) => {
  const { text } = await askJson({
    model,
    system: withSchema(CLASSIFY_PROMPT, CLASSIFY_SCHEMA),
    user: [
      renderEmail(bundle).slice(0, CLASSIFY_MAIL_CHARS),
      ...texts.map((t) => `\n===== Start of attachment ${t.name} =====\n${t.text.slice(0, CLASSIFY_ATTACHMENT_CHARS)}`),
    ].join("\n"),
    schema: CLASSIFY_SCHEMA,
    name: "email_class",
    maxTokens: 400,
  });
  return JSON.parse(text);
};

// Step 2: the details
const LOCAL_RULES = `The class of the email is already decided and given at its start: copy it to classification.

Check these points before you answer:
- standard: copy it from the list "Standards written in this email" given at the start of the email. If that list is empty, every standard is "". When one standard covers a whole list of tests ("as per ..."), write it for every test of that list. It is never a customer_reference.
- method_or_section: the method, test, part or section number, only if written. Never write a value you assume or think is implied.
- Write one tests[] entry for each test: different methods, different pulses and different rows of a table are separate entries, each with only its own values.
- conditions: copy every value given for that test, with duration, axes, cycles, limits, and when it is done (for example after another test).
- discipline: environmental = temperature, humidity, altitude, salt, rain, sun, fungus; mechanical = vibration, shock, bump, drop, acceleration, strength; ingress_protection = IP codes, dust and water entry; emi_emc = emission, susceptibility, immunity, ESD, surge, transients, pulses; electrical = insulation, high voltage, resistance; other = chemical, material, paint, fire and all other tests.
- quantity: null when it is not written, not 1.`;

const LOCAL_PROMPT = withSchema(`${SYSTEM_PROMPT}\n\n${LOCAL_RULES}`, ANALYSIS_SCHEMA);

// Test standards written in a text ("MIL-STD-461G", "IEC 60068-2-30", "JSS 55555"...),
// without the quality certificates companies put in their signatures
const NUMBER = "[- :]?(?:[A-Z]{1,2}[- ]?)?\\d{2,}[A-Z]?(?:[-/.]\\d+[A-Z]?)*";
const STANDARDS = [
  new RegExp("\\b(?:MIL[- ]?(?:STD|DTL|PRF)|RTCA[ /]?DO|IEC|ISO|JSS|ASTM|CISPR|GSFC)" + NUMBER, "gi"),
  // Also ordinary words ("do 25 tests"), so only in capitals
  new RegExp("\\b(?:MIL-[SEI]|DO|EN|IS|DIN|BS(?: EN)?|UL|SAE|AIS|JIS|NES|QM|LV|ECE)" + NUMBER, "g"),
];
const CERTIFICATE = /(9001|14001|17025|45001|27001|13485|9100|20000)/;
const standardsIn = (text) => {
  const found = new Map();
  const all = STANDARDS.flatMap((re) => String(text || "").match(re) || []);
  for (const m of all) if (!CERTIFICATE.test(m)) found.set(squash(m), found.get(squash(m)) || m.trim());
  return [...found.values()].slice(0, 60);
};

// "N/A" and the like mean "not stated"
const NOT_STATED = /^\s*(n\/?a|nil|none|null|not (stated|specified|mentioned|given|provided|available|applicable)|unknown|-+)\s*\.?\s*$/i;
const blankNotStated = (v) => {
  if (typeof v === "string") return NOT_STATED.test(v) ? null : v;
  if (Array.isArray(v)) return v.map(blankNotStated).filter((x) => x !== null);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankNotStated(x)]));
  return v;
};

const squash = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const digits = (s) => String(s || "").replace(/\D/g, "");

/**
 * Remove values the model made up: a standard or method whose numbers are not in the
 * email (or that it calls "implied"), and an email address, phone number or reference that is not there. Empty products
 * are dropped. Changes `result`; returns one line for each value removed.
 */
const checkAgainstText = (result, text) => {
  const all = squash(text);
  const allDigits = digits(text);
  const removed = [];
  const madeUp = new Set();
  const inText = (v) => {
    if (/\b(implied|assumed|presumed|or similar|or equivalent)\b/i.test(v) && !all.includes(squash(v))) return false;
    const numbers = v.match(/\d{2,}/g) || [];
    return numbers.length ? numbers.every((n) => all.includes(n)) : true;
  };
  for (const t of result.tests || []) {
    for (const key of ["standard", "method_or_section", "procedure_or_category"]) {
      if (t[key] && !inText(t[key])) {
        madeUp.add(t[key]);
        t[key] = null;
      }
    }
  }
  for (const v of madeUp) removed.push(`"${v}" is not in the email: removed`);

  const c = result.customer || {};
  if (c.contact_email && !all.includes(squash(c.contact_email))) {
    removed.push("Contact email is not in the email: removed");
    c.contact_email = null;
  }
  if (c.contact_phone && !allDigits.includes(digits(c.contact_phone).slice(-8))) {
    removed.push("Contact phone is not in the email: removed");
    c.contact_phone = null;
  }
  if (result.customer_reference && !all.includes(squash(result.customer_reference))) {
    removed.push("Customer reference is not in the email: removed");
    result.customer_reference = null;
  }
  result.eut_items = (result.eut_items || []).filter((e) => e && Object.values(e).some((v) => v !== null && v !== ""));
  return removed;
};

//Analyse one email bundle with the local model.
//Returns { model, result, seconds, usage:{input_tokens, output_tokens}, notes[], truncated }
const analyzeEmailLocal = async (bundle) => {
  const { model, nCtx } = await serverInfo();
  const { attachments } = flatten(bundle);
  const { texts, notes } = await attachmentTexts(attachments);

  const started = Date.now();
  const sorted = await classify(model, bundle, texts);
  const emailText = [renderEmail(bundle), ...texts.map((t) => t.text)].join("\n");

  let userText = [
    `Class of this email: ${sorted.classification}`,
    `Standards written in this email: ${standardsIn(emailText).join("; ") || "(none)"}`,
    "",
    renderEmail(bundle),
    ...texts.map((t) => `\n===== Attachment: ${t.name} =====\n${t.text}`),
    ...notes.filter((n) => /NOT READ/.test(n)).map((n) => `\nNote: attachment ${n}`),
  ].join("\n");

  // Fit the context: prompt (with the schema) + email + answer
  const room = nCtx - SAFETY_TOKENS - (await countTokens(LOCAL_PROMPT)); // email + answer
  const budget = room - MIN_ANSWER_TOKENS;
  if (budget < 500) throw new Error(`The local model's context (${nCtx} tokens) is too small for email reading. Start llama-server with -c 16384 or more.`);
  let truncated = false;
  let n = await countTokens(userText);
  for (let i = 0; i < 4 && n > budget; i++) {
    truncated = true;
    userText = `${userText.slice(0, Math.floor((userText.length * budget) / n * 0.95))}\n[...cut to fit the local model's context]`;
    n = await countTokens(userText);
  }
  const maxAnswer = Math.max(MIN_ANSWER_TOKENS, room - n);

  const { text, finish, usage } = await askJson({
    model,
    system: LOCAL_PROMPT,
    user: userText,
    schema: ANALYSIS_SCHEMA,
    name: "email_analysis",
    maxTokens: maxAnswer,
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  if (finish === "length") throw new Error(`The answer was cut off at ${maxAnswer} tokens (${seconds}s): the email needs a longer answer than the local model's context (${nCtx} tokens) has room for`);

  let result;
  try {
    result = emptyToNull(blankNotStated(JSON.parse(text)));
  } catch {
    throw new Error(`The local model did not return valid JSON (${seconds}s): ${text.slice(0, 200)}`);
  }
  if (!result || typeof result !== "object" || Array.isArray(result))
    throw new Error(`The local model did not return a JSON object (${seconds}s): ${text.slice(0, 200)}`);
  result.classification = sorted.classification;
  result.classification_reason = sorted.classification_reason;
  if (NO_DETAILS.includes(sorted.classification)) {
    Object.assign(result, { eut_items: [], tests: [], services: [], missing_fields: [] });
  }
  const removed = checkAgainstText(result, emailText);
  result.eut_items = result.eut_items.map(normalizeEut);
  result.free_mail_sender = FREE_MAIL_DOMAINS.test(result.customer?.contact_email || bundle.from?.address || "");
  return {
    model,
    result,
    seconds,
    usage,
    notes: [...notes, ...removed, ...(truncated ? ["Email cut to fit the local model's context"] : [])],
    truncated,
  };
};

module.exports = { analyzeEmailLocal, classify, checkAgainstText, blankNotStated, standardsIn };
