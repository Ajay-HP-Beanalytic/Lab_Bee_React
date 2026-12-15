# Local AI and Claude cost work: progress and resume guide

> **Update 14 Dec 2026:** Claude is no longer used. Lab Bee reads emails with the local AI on the GPU PC. See [LOCAL_LLM_LAPTOP_GUIDE.md](LOCAL_LLM_LAPTOP_GUIDE.md), "Lab Bee uses only the local AI". The parts below about the Claude key, cost and credits are history.

**Paused on:** 2 Dec 2026  
**Branch:** `feature/local-llm-in-server` (from `main` after PR #52)  
**Committed:** nothing yet. Every change below is only in the working copy.  
**Server guide:** [LOCAL_LLM_SERVER_GUIDE.md](LOCAL_LLM_SERVER_GUIDE.md) covers installing, loading and running the model.  
**Long-term plan:** [LOCAL_AI_ASSISTANT_PLAN.md](LOCAL_AI_ASSISTANT_PLAN.md) covers RAG over documents and emails, which comes later.

---

## 1. Where we stopped

| Part | What | State |
|---|---|---|
| Step 1 | Open-weight model (Qwen3-1.7B) on the Lab Bee server, as service `llm-chat` | **Done and running.** Measured: ~38 tokens/s reading, ~17 tokens/s writing |
| Step 2 | "Ask Lab Bee (beta)" chat page inside Lab Bee | **Built and tested on dev** through the SSH tunnel |
| Part 1 | Email intake: new classes (slot request, service enquiry), service catalogue, routing | **Built and unit-tested.** Not yet tried on real emails |
| Part 2 | Claude usage and cost log, credits, Admin card, Claude vs local comparison page | **Built and tested** (dev database plus a fake model server). Not yet opened in the browser |
| Part 3 | Quotation Settings (SAC/HSN, GST, validity, payment terms), departments list, learning departments | **Not started.** Design is in §6 |

### What to do first when resuming
1. **Replace the dev Claude API key.** Since 14 Nov, Claude rejects it with `invalid x-api-key`. About 170 emails in the dev `inbound_emails` table ended with errors: 64 had no key (27–28 Oct) and about 106 were rejected (14 Nov). They can be re-run once the key works.
2. **Raise the model's context on the server to 16,384 tokens** (server guide §9). Without this the comparison page refuses to run, because an average email needs about 7,000 tokens and the model now has 4,096.
3. Follow the test checklist in §5.
4. Commit only after testing. §8 lists what to commit and what never to commit.

---

## 2. Decisions taken (with the reasons)

| Topic | Decision |
|---|---|
| Where the model runs | On the Lab Bee server srv560733 (62.72.59.80, Hostinger KVM 2: 2 vCPU, 8 GB). **Never** on srv1002081 (89.116.21.64), which hosts the other apps. |
| GPU or bigger server | No. GPU rental costs about 45 credits/hour. A KVM 8 (₹4–5k/month) is **not worth it for email reading alone** (see Claude cost below). Revisit only for RAG or a bigger local model. |
| Chatbot access | Administration only. Other departments can be given the "Ask Lab Bee (beta)" menu later in Users & Access. |
| Chat history | Not saved. |
| Chat location | Its own menu page. |
| Email reading for now | **Claude API** (`CLAUDE_PROVIDER=anthropic`, model `claude-sonnet-5-5`), for a few days of testing. |
| Confidential emails | Never sent to Claude. Handled manually, as before. "DGAQA" stays in the confidential keyword list. |
| Local model's role | Compare it with Claude on the same emails, record verdicts, decide later. |
| New email classes | `slot_request` and `service_enquiry` only. Invoices, vendor offers and similar stay `not_rfq`. |
| Service-only enquiry (reliability / software / training) | An enquiry with **no test lines**, team **Services**, handled by Admin and sales (Accounts, Marketing). |
| Slot request | Attached to its enquiry if one exists, otherwise a new enquiry marked "Slot request". |
| Claude credits view | Admin card on the Enquiry Dashboard. Credit purchases are entered in Quotation Settings → AI credits. |
| Comparison page | Admin picks a stored email, then runs Claude and/or the local model on it. Results are side by side and saved with a verdict. |
| Quotation Settings contents (Part 3) | SAC/HSN per quote type, GST % plus validity plus payment terms, departments list, AI credits. |
| Departments (Part 3) | "Learn plus managed list": save the department a person chooses for a test, and reuse it next time. Departments become an editable list, so new test facilities can be added later. |

### Claude cost, measured on dev data (Oct–Nov 2026)
- 149 emails read by `claude-sonnet-5-5`. On average each used **7,032 input tokens** and **685 output tokens**.
- That is **about $0.021 (≈ ₹2) per email**, or **about $4 (₹350–400) a month at 200 emails**. Opus 5.5 costs about 2× that.
- Logged cost so far: Oct $1.45, Nov $1.67.
- The Claude API **does not report the prepaid credit balance**. The Admin API has usage and cost reports but no balance. So Lab Bee shows *credits entered − cost it logged*. The Claude Console remains the exact figure.

---

## 3. What was built, part by part

### Step 2: Ask Lab Bee (beta) chat page
| File | Role |
|---|---|
| `Backend/assistant/AssistantAPI.js` | `GET /api/assistant/status` returns online/offline and the model name. `POST /api/assistant/chat` streams the answer as text. It talks to llama-server through the `openai` package at `LOCAL_LLM_URL` (default `http://127.0.0.1:8081`). |
| `frontend/src/Assistant/AskLabBee.jsx` | The chat page at `/ask_lab_bee`: answer streams word by word, Stop, New chat, copy, Online/Offline chip, safe Markdown display. |
| `Backend/index.js` | Registers `assistantAPIs(app)`. |
| `Backend/access/accessControl.js` | Menu key `assistant`. |
| `frontend/src/Pages/menuCatalog.jsx`, `frontend/src/App.js` | Menu item and route. |

Limits and guardrails in `AssistantAPI.js`:
- **Access:** the user must be logged in and have the `assistant` menu (401/403 otherwise).
- **Message size:** at most 6,000 characters per question. The history sent to the model is the last 12 messages, cut to 9,000 characters.
- **Answer size:** at most 1,000 tokens, temperature 0.6.
- **One answer at a time per user**, and at most 3 people waiting (HTTP 429 otherwise).
- **Stop or leaving the page** stops the model's answer.
- **System prompt:** it is a lab assistant, it **cannot see Lab Bee data**, it never invents numbers or clauses, and it answers briefly.
- **Streaming through nginx** works because of the `X-Accel-Buffering: no` header; no nginx change is needed.

### Part 1: email classification and routing
| File | Change |
|---|---|
| `Backend/FeasibilityAutomation/intake/emailIntakeAgent.js` | **Prompt:** full offer list (TS1, TS2, reliability engineering, software, training/consultancy) and classification rules in priority order. **Schema:** two new classes, `slot_request` and `service_enquiry`; a new `services[]` list (`service_type`: reliability/software/training, `request`, `source`); `tests[]` now holds TS1/TS2 testing only. Prompt pieces are exported for the local model. |
| `.../intake/requestService.js` | **`slot_request`:** followup on an existing enquiry (sets flag `slot_request`, adds the "Slot request" note with the dates asked, keeps the missing-details list), otherwise a new enquiry. **`service_enquiry`:** a new enquiry with `departments = 'SERVICES'` when there are no tests. Flags `service_enquiry`, `services` and `slot_request` are saved in `request_flags`. |
| `.../enquiry/workflow.js` | `SERVICES_TEAM = "SERVICES"`. Testing-stage work on a Services enquiry goes to Accounts/Marketing. `refreshDepartments` keeps Services while there are no tests. |
| `.../enquiry/dashboard.js` | A "Services" row in the by-team table. |
| `frontend/src/test_feasibility_automation/RfqInbox.jsx`, `RfqRequestDetails.jsx`, `rfqInboxHelpers.js` | "Services" team chip, "Slot request" chip, "Services only" chip with a tooltip, and a "Services asked for" list on the enquiry. `SERVICE_LABELS` added. |

Routing after the change:

| Class | No matching enquiry | Matching enquiry |
|---|---|---|
| new_enquiry, tender_notice | create | followup (customer) / duplicate (staff) |
| service_enquiry | create (team Services if no tests) | same as above |
| slot_request | create, flag Slot request | followup plus Slot request flag and note |
| enquiry_followup | create | followup |
| po_or_approval | ignored (PO step later) | linked |
| internal / not_rfq | ignored | linked |

Who sees a Services enquiry: Administration, Accounts and Marketing (scope "all"). TS1 and TS2 don't see it unless it is assigned to them.

### Part 2: Claude usage, credits and the comparison
| File | Role |
|---|---|
| `.../intake/claudeClient.js` | New `forFeature(feature)`: same `messages.create` / `messages.stream` as the SDK, plus logging of every answer's tokens. |
| Callers switched to `forFeature` | `emailIntakeAgent.js` (`email_intake`), `enquiry/testLines.js` (`test_lines`), `enquiry/customerProfile.js` (`customer_profile`), `masterData/scopeClassifier.js` (`scope_classifier`). |
| `.../intake/aiUsage.js` | Tables `ai_usage_log` and `ai_credit_purchases`. Cost per call: cache writes at 1.25×, cache reads at 0.1× the input price. `summary()` gives credits bought/used/left, next expiry, this month, by feature, per email. Warnings: no credits, credits below $5, expiry within 30 days. On first creation it copies past email usage from `inbound_emails`. Logging never breaks a feature. |
| `.../intake/modelPrices.js` | Prices per million tokens: Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50. |
| `.../intake/attachmentContent.js` | New `attachmentTexts()`: text of PDF (text layer), Excel, Word and txt/csv attachments, for a text-only model. |
| `.../intake/localIntakeAgent.js` | `analyzeEmailLocal(bundle)`: same prompt and JSON schema as Claude, sent to llama-server with `response_format: json_schema`, temperature 0.1, at most 3,000 answer tokens. It reads the context size from `/props`, counts tokens with `/tokenize`, and cuts long emails to fit (the result says so). It refuses if the context is too small, and reports invalid or cut-off JSON. |
| `Backend/FeasibilityAutomation/AiAdminAPI.js` | Admin-only routes (below). Table `ai_model_comparisons`. Runs work in the background, and only one local run at a time. |
| `frontend/src/Assistant/AiUsageCard.jsx` | Admin card: credits left (est.), next expiry, cost and tokens this month, per email, last months, cost by feature. |
| `frontend/src/test_feasibility_automation/EnquiryDashboard.jsx` | Shows the card for Administration. |
| `frontend/src/Assistant/AiCompare.jsx` | Page `/ai_compare` ("Claude vs Local AI (temp)", Admin menu). Email list with search. Buttons **Analyze with Claude** and **Analyze with local model**. Field-by-field table (same / differs / only one), Good / Partly / Wrong verdict with a note, raw JSON. |
| `frontend/src/Quote/QuotationSettings.jsx` | Page `/quotation_settings` (menu: Enquiries & Quotes → Quotation Settings). For now only the **AI credits** tab (Admin): add or remove purchases (amount, date, expiry), plus the usage card. |
| `Backend/index.js` | Registers `aiAdminAPIs(app)`. |
| `Backend/access/accessControl.js` | Menu keys `quotation_settings` and `ai_compare`. |
| `frontend/src/Pages/menuCatalog.jsx`, `frontend/src/App.js` | Menu items and routes for both pages. |

API routes (all Administration only):

| Method | Path | What |
|---|---|---|
| GET | `/api/ai/usage` | Credits, this month, months, by feature, per email, purchases, warnings |
| POST | `/api/ai/credits` | `{amount_usd, purchased_on, expires_on?, note?}` |
| DELETE | `/api/ai/credits/:id` | Remove a purchase entry |
| GET | `/api/ai/compare/emails?search=` | Emails the AI read (not confidential), local verdict counts, local model status |
| GET | `/api/ai/compare/:emailId` | The email, the stored Claude result and all runs |
| POST | `/api/ai/compare/:emailId/run` | `{engine: "claude" \| "local"}` starts a background run |
| POST | `/api/ai/compare/runs/:runId/verdict` | `{verdict: good\|partly\|wrong, note}` |

New database tables (created when the backend starts):

| Table | Holds |
|---|---|
| `ai_usage_log` | One row per Claude call: feature, model, input/cache-write/cache-read/output tokens, cost_usd, time |
| `ai_credit_purchases` | Credits bought: amount_usd, purchased_on, expires_on, note, added_by |
| `ai_model_comparisons` | Comparison runs: email_id, engine, model, status, result JSON, seconds, tokens, cost, notes, error, verdict, verdict_note |

Comparison safety:
- **Not listed:** confidential emails, and emails that staff released to the AI.
- **Checked again before each run:** the email goes through the same confidentiality and internal-mail checks as the intake, and is not sent if either fails.
- **Nothing in the enquiries or `inbound_emails` changes.**
- **Cost:** a Claude run costs about $0.02 and is logged. A local run costs nothing but uses the server CPU for about 3–4 minutes, at low priority.

---

## 4. Environment variables involved (names only)

| Variable | Where | Value / meaning |
|---|---|---|
| `CLAUDE_PROVIDER` | Backend .env | `anthropic` (set) |
| `ANTHROPIC_API_KEY` | Backend .env | Claude API key. **Dev key currently invalid**: replace it. |
| `CLAUDE_INTAKE_MODEL` | Backend .env | `claude-sonnet-5-5` (set) |
| `EMAIL_INTAKE_ENABLED` | Backend .env | `true` (set) |
| `LOCAL_LLM_URL` | Backend .env (optional) | Default `http://127.0.0.1:8081`. On dev this works through the SSH tunnel. |

Never commit `Backend/.env.development` or `Backend/.env.production`.

---

## 5. Test checklist (not done yet)

**Before testing:** open the SSH tunnel from your PC (server guide §7), and raise the server context to 16,384 (server guide §9).

1. **Ask Lab Bee:** shows Online · Qwen3-1.7B-Q4_K_M. Ask a question, press Stop mid-answer, try New chat.
2. **Quotation Settings → AI credits:** add the real purchase from the Claude Console (amount, date, expiry). The card should show credits left. Remove a test entry.
3. **Enquiry Dashboard** (`/rfq_dashboard`; the menu item is hidden): the Claude AI usage card shows for Admin. Log in as a non-admin and check that it is hidden.
4. **Email intake with the new prompt** (after fixing the API key):
   - a slot request without a PO: new enquiry with the "Slot request" chip;
   - a slot request on an existing enquiry: flag and note added;
   - a reliability / software / training enquiry: team "Services", no tests, a "Services asked for" list; TS1 and TS2 users don't see it;
   - a testing enquiry that also asks for MTBF: normal TS1/TS2 enquiry plus a services list;
   - a DGAQA mail: still confidential.
5. **Claude vs Local AI page:** pick 10–20 varied emails, run both, mark verdicts. Watch the time per email, and check that Lab Bee stays responsive during local runs.
6. **Usage log:** after a few runs, the dashboard card's "This month" grows. The tooltip shows the split by feature.

---

## 6. Pending: Part 3 design (agreed, not started)

### 6.1 Quotation Settings → Quote types
- **Table `quote_settings`, one row per quote type:**
  - quote types: TS1 Environmental, TS2 EMI/EMC, Reliability, Software (ItemSoft);
  - columns: `quote_type`, `label`, `code_kind` (SAC/HSN), `sac_hsn_code`, `gst_percent`, `validity_days`, `payment_terms`, `updated_by`, `updated_at`.
- **Seed:** TS1 and TS2 SAC `998346`, the value hardcoded today. Leave Reliability and Software **blank** for Accounts to fill in; don't guess the codes.
- **Replace the hardcoded `SAC_NO = "998346"`** in `Backend/FeasibilityAutomation/enquiry/testLines.js` with the setting for the line's quote type.
- **Quotation page** (`frontend/src/Quote/Quotation.js`): new rows default to the setting, not an empty SAC.
- **Word templates** (`frontend/src/templates/EnvironmentalQuoteTemplate.docx`, `EMICQuoteTemplate.docx`, `ReliabilityQuoteTemplate.docx`, `ItemSoftQuoteTemplate.docx`): GST, validity and payment terms are written inside the templates today. To print the settings, add placeholders such as `{gst_percent}`, `{validity_days}`, `{payment_terms}`, and pass the values from `DocToPdf.js`.
- **Who edits:** Administration (and Accounts if wanted, through the menu access).

### 6.2 Departments list (new test facilities later)
TS1/TS2 is hardcoded in many places today, so this is the larger job:
- **Database:** `department ENUM('TS1','TS2')` in `lab_scope`, `test_types`, `test_name_links`, `test_prices` (`feasibility_tables.js`). Change these to `VARCHAR(10)`; existing values stay.
- **`enquiry/workflow.js`:** `TESTING = {TS1: "TS1 Testing", TS2: "TS2 Testing"}`, `TS1_DISCIPLINES`, `TS2_DISCIPLINES`.
- **`enquiry/testLines.js`:** the `DEPARTMENTS` map (discipline → TS1/TS2).
- **`access/accessControl.js`:** `ENQUIRY_SCOPES = ["all","TS1","TS2","none"]`.
- **Frontend:** the Change team dialog (`RfqRequestDetails.jsx`), team chips and filters, and the master-data pages (Test Types, Test Pricing, NABL Scope, Durations).

Plan:
- **New table `lab_departments`:** `code`, `name`, `description`, `labbee_department` (the Users & Access department that does the testing, e.g. "TS1 Testing"), `quote_type`, `is_active`, `sort_order`. Seed TS1 and TS2.
- **Read the list from this table** in place of the hardcoded maps above. Access scopes become `all`, the department codes and `none`.
- **First version:** routing, enquiries and access use the list. The master-data pages follow, because a new facility also needs its test types, prices and scope.

### 6.3 Learning the department
- **New table `department_rules`:** `match_kind` (discipline / test_name), `match_value` (normalised), `department_code`, `source` (system / person), `created_by`, `hits`, `updated_at`.
- **Seed** it from today's discipline maps (environmental, mechanical, ingress_protection, climatic → TS1; emi_emc, rf, emi, emc → TS2).
- **When a person uses Change team** on an enquiry the system couldn't place ("Team?"), save each unclear test name → the chosen department (only when one department is chosen).
- **`departmentsCheck` order:** test type → discipline rule → learned test-name rule → name matcher → unclear.
- **Admin can view and remove** learned rules in Quotation Settings → Departments.

---

## 7. Later steps (from LOCAL_AI_ASSISTANT_PLAN.md)
- **RAG:** Ask Lab Bee answers from Org Documents, standards, procedures and quotes, with sources. It needs an embedding model and a vector index, and probably more RAM or CPU. That's when to revisit KVM 8 or an office machine.
- **Read-only Lab Bee data** for the chatbot, through fixed, permission-checked queries (never SQL written by the model).
- **Decide from the comparison verdicts** whether any intake task can move to a local model, for example confidential emails, which get no AI help today.
- **Guardrails to keep** for any local-model task:
  - one narrow job per call, and forced JSON schema;
  - pick from fixed lists, and check every value against the source text;
  - numbers come from the database, never the model;
  - temperature 0–0.2 for extraction;
  - email text is data, not instructions;
  - read-only access;
  - human review, and a fallback to Claude or a person when a check fails;
  - a scored test set before switching any task.

---

## 8. Committing (when tested)
- Use the `git-commit-push` skill or a normal commit on `feature/local-llm-in-server`.
- **Never stage:**
  - `Backend/.env.development`, `Backend/.env.production`;
  - master_data files, the "Sample TS1 Testing Reports" folder, `lab-bee-issued-reports/`.
- Planning documents (`LOCAL_AI_ASSISTANT_PLAN.md`, `SLOT_TENTATIVE_AND_EUT_LINK_PLAN.md`, this file and the server guide) go in only if you decide to.
- Commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. A PR body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- **Production deploy:** backend restart under pm2 (the new tables are created at start), frontend build to `/var/www/labbee`. The `llm-chat` service must be running for the chat and the local comparison.

## 9. Tests already run
- **Routing for every class**, with and without a matching enquiry: correct.
- **`aiUsage` on the dev database:**
  - tables created, and 149 past email usages copied;
  - a $10 test purchase gave $8.33 left (then removed);
  - invalid input rejected (amount 0, bad date, expiry before purchase);
  - cache cost maths correct ($0.0034 for 1k input + 2k cache read + 100 output on Sonnet 5.5; test row removed).
- **`localIntakeAgent` against a fake llama-server: 10 of 10 checks.** Model name, JSON parsing, schema sent, temperature and max tokens, attachment text included and logo skipped, long email cut to fit, 4,096 context refused, invalid JSON reported, cut-off answer reported.
- **Ask Lab Bee backend e2e** (earlier): status, streaming, auth 401/403, size limit 400, busy 429, history trimming. All pass.
- **eslint:** clean on every changed frontend file.
- **Not yet done:** a real Claude run with the new prompt, a real local-model run, and the new pages in the browser.
