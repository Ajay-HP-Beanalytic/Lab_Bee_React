// Email intake agent: classifies an incoming email and extracts RFQ details.
//
// Order of checks:
//  1. Confidentiality policy  -> "confidential" (staff only, nothing sent to AI)
//  2. Internal staff mail     -> "internal" (no AI; attached to the thread later)
//  3. AI extraction           -> "analysed"
//
// The AI is the lab's own model (localAi.js, localIntakeAgent.js) unless
// AI_PROVIDER=claude. The Claude settings below are then used.
//
// With AI_PROVIDER=claude, Claude is reached through Microsoft Foundry when ANTHROPIC_FOUNDRY_API_KEY is
// set, otherwise through the Claude API with ANTHROPIC_API_KEY.
//   CLAUDE_PROVIDER      - "anthropic" or "foundry" (optional, see getClient)
//   ANTHROPIC_FOUNDRY_API_KEY, ANTHROPIC_FOUNDRY_RESOURCE (or ANTHROPIC_FOUNDRY_BASE_URL)
//   CLAUDE_INTAKE_MODEL  - model ID or Foundry deployment name (default claude-opus-5-5)
//   INTERNAL_DOMAINS     - staff email domains (default beanalytic.com)

const { forFeature } = require("./claudeClient");
const { isLocalAi } = require("./localAi");
const { checkConfidential } = require("./confidentialityPolicy");
const { prepareAttachments } = require("./attachmentContent");
const { normalizeEut } = require("./normalize");

const MAX_BODY_CHARS = 30000;

const FREE_MAIL_DOMAINS =
  /@(gmail|googlemail|yahoo|ymail|rediffmail|hotmail|outlook|live|msn|icloud|me|aol|proton|protonmail|zoho)\.[a-z.]+$/i;

const internalDomains = () =>
  (process.env.INTERNAL_DOMAINS || "beanalytic.com")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

const isInternal = (address) => {
  const domain = (address || "").split("@")[1]?.toLowerCase();
  return !!domain && internalDomains().includes(domain);
};

const isForward = (subject) => /^\s*(fw|fwd)\s*:/i.test(subject || "");

const SYSTEM_PROMPT = `You read emails received by the sales mailbox of BE Analytic Solutions, an NABL-accredited testing laboratory in Bangalore, India.
What the company offers:
- Environmental & mechanical testing (TS1): high/low temperature, thermal shock, humidity, temperature cycling, altitude/low pressure, salt fog, vibration, mechanical shock, bump, drop, ingress protection (IP), burn-in, ESS, etc.
- EMI/EMC testing (TS2): conducted/radiated emission and susceptibility (e.g. MIL-STD-461, DO-160 EMI sections), ESD, surge, EFT, lightning induced transients, etc.
- Reliability engineering services: MTBF / reliability prediction, FMEA, FMECA, FTA, derating analysis, RAMS, reliability calculation and analysis, etc.
- Software: ItemSoft Toolkit (reliability software), FRACAS software, AI-powered software solutions.
- Training and consultancy: reliability and safety training and consultancy.
Customers send requests for quotation (RFQ), slot requests, clarifications, purchase orders and other mail. Staff reply and forward mails internally.

Your job: classify the email and extract the details needed to check feasibility and prepare a quotation. Answer only with the JSON object described by the output schema.

Classification (choose the first that fits):
- tender_notice: a tender/bid/RFx notice from a procurement portal (e.g. SRM), usually with a bid number and closing date.
- po_or_approval: a purchase order, work order or quotation acceptance (also when it asks for a slot at the same time).
- slot_request: a customer asks to book, reserve, confirm or check the availability of a testing slot or dates, without a PO (with or without a quotation).
- new_enquiry: a customer asks for a quotation, budgetary quote, feasibility or availability of TESTING (TS1 or TS2) for the first time. Use this also when testing is asked together with reliability, software or training services.
- service_enquiry: a customer asks for a quotation, proposal, demo or details of reliability engineering, software or training/consultancy only, with no testing.
- enquiry_followup: a customer adds information to, or chases, an earlier enquiry (e.g. replies with dimensions we asked for, "did you get my email?").
- internal_discussion: lab staff discussing a request among themselves (forwarding for feasibility, sharing prices, etc.).
- not_rfq: anything else (facility visit requests, invoices and payments, vendor offers, support requests, reminders, newsletters, spam).

Extraction rules:
- Copy values exactly as written. Never guess, estimate or convert units. If a text value is not stated, use an empty string ""; if a number is not stated, use null.
- Record dimensions as three numbers with the unit as written. If the order is given (e.g. WxDxH), map it to length/width/height and keep the original text in dimensions_as_written.
- When a mail was forwarded, the customer is the ORIGINAL external sender, not the staff member who forwarded it.
- Create one tests[] entry per distinct test (and per procedure if they are priced separately). Put severities, temperatures, durations, levels, categories and procedures in the fields provided.
- Create one eut_items[] entry per distinct product/version/unit type, with its quantity.
- Read the email body, forwarded mails and all attachments. Say where each test came from in source.
- missing_fields: list what the lab still needs to quote (for example: EUT dimensions, EUT weight, quantity, test standard, test severity/profile, test duration, operating condition during test). Only list fields that are really missing.
- requested_info: list what the customer wants in the reply besides the price (e.g. NABL certificate, lead time, earliest start date, payment terms, validity).
- tests[] holds TS1/TS2 testing only. Put each requested reliability, software or training/consultancy item in services[] instead, with what was asked as written.
- non_testing_service: true when they ask for reliability engineering, software, training, consultancy, design, calibration or other non-testing work.
- asks_for_quote: true when they ask for a price, quotation, budgetary quote, proposal or offer (not only feasibility or availability).
- For a slot_request, put the dates or period asked for in requested_test_window.
- For not_rfq and internal_discussion, leave eut_items, tests, services and missing_fields empty.`;

// Structured-output schema. Rules of the API: every object lists all its fields
// as required and sets additionalProperties:false, and at most 16 nullable
// fields are allowed. So text fields use "" for "not stated" (turned into null
// in code) and only the numeric fields are nullable.
const str = (description) => ({ type: "string", ...(description && { description }) });
const num = (description) => ({ type: ["number", "null"], ...(description && { description }) });
const strList = (description) => ({ type: "array", items: { type: "string" }, description });
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const ANALYSIS_SCHEMA = obj({
  classification: {
    type: "string",
    enum: [
      "new_enquiry",
      "service_enquiry",
      "slot_request",
      "enquiry_followup",
      "po_or_approval",
      "tender_notice",
      "internal_discussion",
      "not_rfq",
    ],
  },
  classification_reason: str(),
  summary: str("One or two sentences."),
  customer: obj({
    company_name: str(),
    contact_person: str(),
    contact_email: str(),
    contact_phone: str(),
  }),
  customer_reference: str("Customer's RFQ / bid / opportunity / PO number."),
  deadline: str("Quote or bid due date as written."),
  requested_test_window: str("When they want testing done, as written."),
  eut_items: {
    type: "array",
    items: obj({
      name: str(),
      model_or_part_no: str(),
      quantity: num(),
      dimensions_as_written: str(),
      length: num(),
      width: num(),
      height: num(),
      dimension_unit: { type: "string", enum: ["mm", "cm", "m", "in", "ft", ""] },
      weight: num(),
      weight_unit: { type: "string", enum: ["g", "kg", "lb", "t", ""] },
      weight_as_written: str(),
      notes: str(),
    }),
  },
  tests: {
    type: "array",
    items: obj({
      test_name: str("As written by the customer."),
      discipline: {
        type: "string",
        enum: ["environmental", "mechanical", "emi_emc", "electrical", "rf", "ingress_protection", "other"],
      },
      standard: str(),
      method_or_section: str(),
      procedure_or_category: str(),
      conditions: str("Severity, temperatures, levels, durations, cycles, operating state, as written."),
      applies_to: str("Which EUT item(s) / version(s) this test is for."),
      source: str("'body', 'forwarded mail' or the attachment file name."),
    }),
  },
  services: {
    type: "array",
    items: obj({
      service_type: { type: "string", enum: ["reliability", "software", "training"] },
      request: str("What they ask for, as written (e.g. 'MTBF prediction as per MIL-HDBK-217F', 'ItemSoft Toolkit licence')."),
      source: str("'body', 'forwarded mail' or the attachment file name."),
    }),
  },
  requested_info: strList("What the customer wants in the reply besides the price."),
  missing_fields: strList("What the lab still needs to prepare a quotation."),
  urgent: { type: "boolean" },
  non_testing_service: { type: "boolean" },
  asks_for_quote: { type: "boolean" },
});

//Turn "" (not stated) into null, recursively.
const emptyToNull = (v) => {
  if (v === "") return null;
  if (Array.isArray(v)) return v.map(emptyToNull);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptyToNull(x)]));
  }
  return v;
};

const formatAddress = (a) =>
  !a ? "" : typeof a === "string" ? a : a.name ? `${a.name} <${a.address}>` : a.address;

const truncate = (s, n) =>
  (s || "").length > n ? `${s.slice(0, n)}\n[...truncated]` : s || "";

//Render the mail and its forwarded mails (recursively) as plain text.
const renderEmail = (bundle) => {
  const lines = [
    `Subject: ${bundle.subject}`,
    `From: ${formatAddress(bundle.from)}`,
    `To: ${(bundle.to || []).map(formatAddress).join(", ")}`,
    `Cc: ${(bundle.cc || []).map(formatAddress).join(", ")}`,
    `Received: ${bundle.received}`,
    `Attachments: ${(bundle.attachments || []).map((a) => a.name).join(", ") || "none"}`,
    "",
    truncate(bundle.body, MAX_BODY_CHARS),
  ];
  (bundle.forwarded || []).forEach((f, i) => {
    lines.push("", `===== Forwarded mail ${i + 1} (attached to the mail above) =====`);
    lines.push(renderEmail({ ...f, body: f.body ?? f.text }));
  });
  return lines.join("\n");
};

//Collect attachments, readable text and confidentiality markers of a mail and
//every mail forwarded inside it.
const flatten = (bundle, acc = { attachments: [], markers: [], texts: [] }) => {
  acc.attachments.push(...(bundle.attachments || []));
  acc.markers.push({
    subject: bundle.subject,
    sensitivity: bundle.sensitivity,
    categories: bundle.categories,
    labels: bundle.sensitivityLabels,
  });
  acc.texts.push(
    bundle.subject,
    formatAddress(bundle.from),
    ...(bundle.to || []).map(formatAddress),
    ...(bundle.cc || []).map(formatAddress),
    bundle.body ?? bundle.text,
  );
  (bundle.forwarded || []).forEach((f) => flatten(f, acc));
  return acc;
};

//Analyse one email bundle:
//{ subject, from:{name,address}, to[], cc[], received, body, sensitivity,
//  categories[], sensitivityLabels[], attachments[{name, content}], forwarded[] }
//Options:
//  useAi: false          -> only the local checks (nothing is sent anywhere)
//  staffApproved: true   -> a staff member chose to send this confidential email
//                           to the AI: skip the confidentiality and internal-mail
//                           checks and send scanned PDFs/images as well
const analyzeEmail = async (bundle, { useAi = true, staffApproved = false } = {}) => {
  const { attachments, markers, texts } = flatten(bundle);
  const prepared = await prepareAttachments(
    attachments,
    staffApproved ? { sendUnscannable: true } : {},
  );
  const base = { attachmentNotes: prepared.notes };
  const notSent = (why) => ({
    attachmentNotes: attachments.map((a) => `${a.name}: not sent (${why})`),
  });

  const policy = checkConfidential({ markers, texts: [...texts, ...prepared.texts] });
  if (policy.confidential && !staffApproved) {
    return { ...notSent("confidential mail"), decision: "confidential", reasons: policy.reasons };
  }

  const fromAddress = bundle.from?.address || "";
  if (!staffApproved && isInternal(fromAddress) && !isForward(bundle.subject)) {
    return { ...notSent("internal mail"), decision: "internal", reasons: ["sent by lab staff"] };
  }

  if (!useAi) {
    return { ...base, decision: "would_send_to_ai", reasons: [] };
  }

  if (isLocalAi()) {
    const { analyzeEmailLocal } = require("./localIntakeAgent"); // loaded here: it uses this file's prompt and schema
    const out = await analyzeEmailLocal(bundle);
    return { decision: "analysed", reasons: [], model: out.model, usage: out.usage, result: out.result, attachmentNotes: out.notes };
  }

  const model = process.env.CLAUDE_INTAKE_MODEL || "claude-opus-5-5";
  // Large RFQ sheets (dozens of tests) need a big output budget; the SDK requires
  // streaming for requests that may run long, so stream and wait for the result.
  const stream = forFeature("email_intake").messages.stream({
    model,
    max_tokens: 32000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    output_config: { format: { type: "json_schema", schema: ANALYSIS_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: renderEmail(bundle) },
          ...prepared.blocks,
          ...prepared.notes
            .filter((n) => /HELD BACK|NOT READ/.test(n))
            .map((n) => ({ type: "text", text: `Note: attachment ${n}` })),
        ],
      },
    ],
  });
  const response = await stream.finalMessage();

  const textBlock = response.content.find((c) => c.type === "text");
  if (!textBlock || response.stop_reason !== "end_turn") {
    throw new Error(`No complete analysis returned (stop_reason: ${response.stop_reason})`);
  }

  const result = emptyToNull(JSON.parse(textBlock.text));
  result.eut_items = (result.eut_items || []).map(normalizeEut);
  const contactEmail = result.customer?.contact_email || fromAddress;
  result.free_mail_sender = FREE_MAIL_DOMAINS.test(contactEmail);

  return {
    ...base,
    decision: "analysed",
    reasons: [],
    model,
    usage: response.usage,
    result,
  };
};

module.exports = {
  analyzeEmail,
  isInternal,
  isForward,
  FREE_MAIL_DOMAINS,
  // for the local model (localIntakeAgent.js)
  SYSTEM_PROMPT,
  ANALYSIS_SCHEMA,
  renderEmail,
  flatten,
  emptyToNull,
};
