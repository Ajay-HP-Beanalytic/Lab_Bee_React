import { GRAPH_MAKER_HELP, REPORT_HELP } from "./reportHelp";

// Help shown by the "?" button in the app bar, keyed by the first part of the
// page path (e.g. /test_types -> "test_types"). Pages without an entry show
// only the enquiry-to-quotation overview.

export const PROCESS_HELP = {
  title: "From enquiry to quotation",
  summary:
    "Lab Bee is being set up to turn a customer enquiry into a quotation with less passing around. The master data pages below are what the automatic checks read, so keeping them right keeps the quotes right.",
  sections: [
    {
      heading: "The steps",
      points: [
        "1. Enquiry - arrives by email or through the customer portal and appears in Enquiries. The testing team (TS1 or TS2, by the tests) is notified.",
        "2. Feasibility - each requested test is matched to a test type, then to a chamber that is big and strong enough, covers the temperature / humidity / vibration needed and has valid calibration.",
        "3. Quotation - the matched tests are priced from Test Pricing and a draft quotation is made.",
        "4. Approval - a person checks and approves everything before it goes to the customer.",
        "5. PO and slot - when the PO arrives, a slot is proposed for the testing team to confirm.",
      ],
    },
    {
      heading: "Master data and how it connects",
      points: [
        "Test Types - the list of tests the lab offers (High temperature, Vibration, IPX5, CE102 …). Everything else links to these.",
        "NABL Scope - the lines of the NABL certificate. Linking a line to a test type tells the quote that this test can be offered under NABL.",
        "Job card test names - names used on past job cards, linked to test types so history can be read.",
        "TS1 Chambers - size, load and limits of each chamber and the test types it can run.",
        "Chamber Calibration - calibration dates and status of all chambers and equipment.",
        "Test Pricing - the price of each test type (per hour, per test or per unit).",
        "Test Durations - how the chamber hours of each hourly test are worked out (cycles, dwell, ramp rate by standard, buffer).",
      ],
    },
    {
      heading: "Common terms",
      points: [
        "Sort order - the position of a row in lists and drop-downs. Lower numbers come first; rows without a number come after, by code.",
        "Active - switch off instead of deleting, so old links and history are kept.",
        "Auto / not checked - filled in by the system or AI and still to be checked by a person. Saving or \"Mark checked\" confirms it.",
        "Import / Export - export to Excel, edit, and import back. The import shows a preview of every change before anything is saved.",
      ],
    },
  ],
};

export const PAGE_HELP = {
  // TS1 test reports: made from the job card, followed on the Reports page
  jobcard: { ...REPORT_HELP, title: "Job card - test reports" },
  ts1_reports: REPORT_HELP,
  ts1_graph_maker: GRAPH_MAKER_HELP,
  rfq_inbox: {
    title: "Enquiries",
    summary:
      "Every enquiry, from the RFQ mailbox or the customer portal, followed from feasibility to quote to order. Every step records who did it and when.",
    sections: [
      {
        heading: "Stages and who acts",
        points: [
          "Feasibility & reply, 1: the check - TS1 or TS2 testing team. The AI reads each test's type and the customer's values when the enquiry arrives, and Lab Bee checks by rules whether we can do it. Look at each test, correct what is wrong, then click \"Feasibility done\" (or \"Need details from customer\"). The first person who works on an enquiry is recorded as having it; \"Assign\" gives it to someone else. For partly / not feasible, tick the tests you can't do and why: they are left out of the quote and saved in Future Scope for management.",
          "Can we do it? - for each test Lab Bee compares size, weight, temperatures, ramp rate with this load, vibration force (weight × g), number of batches, chamber status and calibration with the TS1 Chambers page, and suggests a chamber. Open \"What was checked\" for the numbers. These are rules, not the AI; the testing team decides.",
          "Suggested values - when the customer gave no ramp rate or number of axes, or the load needs more than one batch, Lab Bee suggests a value. It counts only after you accept it, and the quotation then says \"assumed\". If the customer confirms it later, click the x on the assumed value.",
          "Hours - worked out step by step from the customer's values and the values you accepted. Grey \"about\" hours count only after you accept the suggestion next to them. Correct the type or values, enter the hours yourself with a reason, split a combined request (IP67 = dust + immersion) or leave a test out of the quote. Your changes are kept and the draft quote follows them.",
          "Waiting for customer - Accounts / Marketing get the missing details from the customer, then click \"Customer sent the details\". It goes back to the same tester.",
          "Feasibility & reply, 2: the reply - Accounts / Marketing send the feasibility confirmation (or regret) from Outlook, then click \"Reply sent\".",
          "Quote - open the draft in the Quotation page from the Quote tab and save it. The page then offers \"Download\" and \"Mark as Quote sent\", so there is no need to come back here. If the customer already asked for a quote, feasibility goes straight here: one reply with the confirmation and the quote.",
          "New customer - the Quote tab shows the company details the AI read from the emails (address, GSTIN, contact). Check them and click \"Save to customer list\"; nothing is added before that. Then add the logo there (choose, drop or paste); it goes on every quotation download for that customer.",
          "Follow-up - the person who sent the quote follows it up (\"Log follow-up\") until it is Won or Lost.",
        ],
      },
      {
        heading: "Using the list",
        points: [
          "My work - only what waits for you: enquiries that are with you (you started on them or they were given to you), and ones nobody has started on at your team's stage. Start each day here; the red count on the tab is what you still have to do.",
          "Year / Month or a date range - shows only enquiries received in that period (the date range is used instead of year / month). The tab counts follow the filter.",
          "Team column - TS1 / TS2 from the tests. \"Team?\" means Lab Bee could not tell (e.g. an electrical test, or no tests read): open it and use \"Change team\". Anyone in TS1, TS2, Accounts or Marketing can change it, and a team chosen by a person is kept.",
          "Dashboard - the Enquiry Dashboard button shows received, quoted and won, speeds and reasons for losing.",
          "Steps bar (Stage column) - the 5 steps of a quotation: 1 Received, 2 Feasibility & reply, 3 Quote, 4 Follow-up, 5 Order. Green = done, blue = now, amber = waiting for the customer, red = late or lost. Point at it to see the steps.",
          "Export Excel - every enquiry received in the selected period (all tabs), with sheets for the tests and their hours / prices, the timeline and the future scope items.",
          "Red time in the Stage column - the enquiry has been in that stage too long, or a follow-up is overdue.",
          "Click a row: the enquiry opens at the step it is in. Click a step, or Back / Next, to look at a step that is done - looking never moves the enquiry, only the action buttons do. Later steps are locked; click one to see what has to be done first. \"Emails & files\" and \"Timeline\" are always there. Something to check again after the reply or at the quote? Use More → \"Back to feasibility check\".",
          "Confidential emails are not sent to the AI. Choose \"Send to AI\" or \"Handle manually\" in the enquiry.",
          "The list refreshes every minute. You also get a notification when something needs your team.",
        ],
      },
      {
        heading: "Icons and chips",
        points: [
          "Quote icon - the customer asked for a price.",
          "Free mail - sent from Gmail / Yahoo etc., so the company may need confirming.",
          "Non-testing - asks for design, consultancy, analysis, calibration or other non-testing work.",
          "Urgent - the customer asked for a quick answer. \"n missing\" - details still needed to quote.",
        ],
      },
    ],
  },

  rfq_dashboard: {
    title: "Enquiry Dashboard",
    summary:
      "How many enquiries came in, how many were quoted and won, how fast, why quotes were lost and what is waiting now. The period is on the date the enquiry was received.",
    sections: [
      {
        heading: "The figures",
        points: [
          "Quoted % - enquiries that got a quote, of all received. Win rate - won ÷ (won + lost); open quotes are not counted.",
          "Received → feasibility / quote sent - median time, from the timeline. Quote → decision - median days to Won or Lost.",
          "Open quotes - value of quotes being prepared or followed up: what can still be won.",
          "Now figures (open by stage, overdue follow-ups, not started, team unclear) are for all open enquiries, whatever the period.",
          "Mails closed as \"Not an enquiry\" or \"Duplicate\" are not counted.",
        ],
      },
      {
        heading: "Where the quotations are now",
        points: [
          "The 5 steps of preparing a quotation: Received (not started yet) → Feasibility & reply (testing team checks, Accounts / Marketing reply; or waiting for the customer) → Quote (Accounts / Marketing prepare and send it) → Follow-up → Order (won / lost).",
          "Each step shows the open enquiries in it now and how many are late. Click a step to open those enquiries.",
        ],
      },
      {
        heading: "Future scope and export",
        points: [
          "Future scope - tests and requirements we could not do (marked at the feasibility check, or a quote lost on capability): why, how often they are asked for and by how many customers.",
          "Export Excel - the dashboard figures plus every enquiry of the period, its tests, timeline and future scope items, one sheet each, ready to filter and pivot.",
          "The page fits phones and tablets: tables scroll sideways.",
        ],
      },
    ],
  },

  future_scope: {
    title: "Future Scope",
    summary:
      "Tests and requirements customers asked for that the lab could not do, so management can decide on adding the facility.",
    sections: [
      {
        heading: "Where the items come from",
        points: [
          "Feasibility done as partly / not feasible: the tester ticks each test that can't be done and chooses why (no chamber, too big, beyond range, standard not in scope, not NABL, other), and can add requirements that aren't a test.",
          "A quote marked Lost for \"Capability\": what the customer needed.",
        ],
      },
      {
        heading: "For management",
        points: [
          "Click an item to set the status (Not reviewed, Under review, Planned, Facility added, Not planned) and write a note: decision, budget, target date. Select several to change their status together.",
          "Only Administration can change the status; everyone else can see the register.",
          "The Enquiry Dashboard shows the most asked-for items; Export Excel downloads the list as shown.",
        ],
      },
    ],
  },

  nabl_scope: {
    title: "NABL Scope",
    summary:
      "The lines of the lab's NABL accreditation certificate(s), with the test types each line covers.",
    sections: [
      {
        heading: "Why it matters",
        points: [
          "A test can be offered as NABL accredited only if a current scope line covers its test type and standard.",
          "Withdrawn standards and inactive lines are kept for history but not used.",
        ],
      },
      {
        heading: "Keeping it up to date",
        points: [
          "Import - choose the NABL annexure PDF (or an Excel file exported from here). You see a preview before saving.",
          "Suggest test types - the AI proposes test types for lines that have none. They show as not checked.",
          "Tick lines and click Mark checked, or edit a line and save, to confirm its test types.",
        ],
      },
    ],
  },

  test_types: {
    title: "Test Types",
    summary:
      "The lab's own list of tests, at the level they are priced and assigned to chambers. This is the common language that links NABL scope, job cards, chambers and prices.",
    sections: [
      {
        heading: "Columns",
        points: [
          "Scope lines - how many NABL scope lines cover this type. 0 means it is not NABL accredited.",
          "Job card names - how many test names used on past job cards mean this type.",
          "Chambers - how many TS1 chambers can run it. 0 means the feasibility check cannot find a chamber.",
          "Priced - whether it has an active price. \"No price\" means it cannot be quoted automatically.",
        ],
      },
      {
        heading: "Changing links",
        points: [
          "Open a type (double-click) to see exactly what it is linked to.",
          "Each link is changed on its own page: scope lines in NABL Scope, chambers in TS1 Chambers, prices in Test Pricing, job card names in the Job card test names tab. This keeps each link in one place.",
          "\"Other names\" and \"What it covers\" help match customer wording to the right type - add the names customers actually use.",
        ],
      },
    ],
  },

  ts1_chamber_specs: {
    title: "TS1 Chambers",
    summary:
      "What each TS1 chamber can do. The feasibility check uses this to decide whether a test fits and in which chamber.",
    sections: [
      {
        heading: "What is checked",
        points: [
          "Inside size and max load (and load limits by ramp rate) against the EUT.",
          "Temperature, humidity, altitude and vibration limits against what the standard needs.",
          "Test types - the chamber is only considered for the types listed here.",
          "Calibration must be valid and the chamber Active and in Good status.",
        ],
      },
      {
        heading: "Test types",
        points: [
          "Fill test types - fills chambers that have none from the job card Tests & Chambers Mapping. They show amber (Auto - to check).",
          "Remove wrong ones by editing the chamber, then save - saving marks them checked (green). Or tick rows and click Mark checked.",
        ],
      },
      {
        heading: "Calibration",
        points: [
          "Calibration is stored once, in Chamber Calibration, and shown here by matching the Chamber ID or one of its Other names.",
          "Click the calibration chip or the calendar button to update it from here. Certificates are uploaded on the Chamber Calibration page.",
          "\"Not found\" means no calibration record matches - add the calibration's ID as an Other name, or save a calibration here.",
        ],
      },
    ],
  },

  ts1_test_pricing: {
    title: "Test Pricing",
    summary:
      "The price of each test type, used to draft quotations. Prices are without GST; NABL and non-NABL cost the same.",
    sections: [
      {
        heading: "How a price is worked out",
        points: [
          "Per hour - rate × hours, at least the minimum (default 1 hour).",
          "Per test - rate × number of tests (at least the minimum, default 1).",
          "Pre-compliance rate - for tests that cost less as pre-compliance. TS2 EMC: ₹80,000 per test compliance, ₹40,000 pre-compliance; 2 tests = ₹1,60,000 / ₹80,000. If the purpose isn't known, the compliance rate is used.",
          "Per unit - rate × number of units (e.g. per chemical, per power cable).",
          "Add-on - an extra rate per add-on item (e.g. ₹6,500 per extra cable on CS114).",
          "Use \"Try it\" in an open price to check the amount for given hours or quantities.",
        ],
      },
      {
        heading: "Warnings",
        points: [
          "Test types without a price are listed at the top - they cannot be quoted automatically.",
          "A test type in more than one active price is flagged, because the quote would not know which to use.",
        ],
      },
    ],
  },

  test_durations: {
    title: "Test Durations",
    summary:
      "How the chamber hours of each test type are worked out for quotations. The enquiry engine uses this to estimate hours from the customer's spec; the tester checks them before the quote.",
    sections: [
      {
        heading: "How hours are worked out",
        points: [
          "Steady (high / low temperature, damp heat, altitude): ramp to the temperature + time there + ramp back, × number of cycles.",
          "Temperature cycling: start → first extreme, dwell, → other extreme, dwell, → back to ambient, for every cycle.",
          "Thermal shock: transition + time to reach temperature + dwell at each extreme, per cycle.",
          "Per axis (vibration, shock, bump): axes × minutes per axis × units tested one after another.",
          "Fixed: the given duration × runs (salt fog, dust, temperature steps).",
          "The buffer (maintenance / setup) is added only when you tick it. The hours to quote are rounded up to whole hours, and at least the minimum.",
        ],
      },
      {
        heading: "Where the values come from",
        points: [
          "First the customer's spec, then the test type's defaults.",
          "The ramp rate comes from the customer's spec or standard and has no default: if it isn't given, it is listed as missing - never guessed.",
          "The ramp is limited to what the chosen chamber can do at that load (TS1 Chambers - load limits).",
          "Rules filled in by the system show amber (Auto - to check). Saving a rule, or ticking rows and Mark checked, confirms it.",
          "Use Try it in an open test type to check the hours for a spec.",
        ],
      },
    ],
  },

  "chamber-calibration": {
    title: "Chamber Calibration",
    summary:
      "Calibration dates, status and certificates of all chambers and equipment.",
    sections: [
      {
        heading: "Using it",
        points: [
          "Status (Up to Date / Expired) is worked out from the due date.",
          "Due soon - due within 45 days. Click a card to see the chambers.",
          "Chambers in Good status are offered in slot booking.",
          "TS1 test chambers also have a page of their own (TS1 Chambers) with size, limits and test types. It reads the calibration from here.",
        ],
      },
    ],
  },
};
