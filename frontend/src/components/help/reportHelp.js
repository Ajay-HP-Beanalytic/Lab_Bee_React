// Help for TS1 test reports: shown by the "?" button on the job card and Reports pages, and by
// "How it works" in the report builder. Same shape as helpContent.js (title, summary, sections).

export const REPORT_HELP = {
  title: "TS1 test reports",
  summary:
    "A test report is made in Lab Bee from the job card, checked by the Quality team, sent to the customer as a draft, and issued as a signed final PDF with a customer link and QR code. Every Word version is kept on the server.",
  sections: [
    {
      heading: "1. Start a report (job card)",
      points: [
        "One test row: press Report on the row once the test has ended.",
        "Several rows in one report (batches of a test, or the stages of an ESS test): tick the rows, then press Make one report (Make the ESS report) above the table.",
        "Open report on a row opens the report it belongs to. If the saved work covers other rows of the job card, they join the report by themselves (a message says which).",
        "The report builder opens. What you type is saved every few seconds; close it and come back later, anyone can continue it.",
      ],
    },
    {
      heading: "2. The report builder, step by step",
      points: [
        "Report Info - report type (NABL / Non-NABL), test code, report number (needed for every draft), ULR number (needed only for the final NABL report), issue date, the lab's temperature, humidity and pressure (pressure is filled in; change it only if needed; an empty temperature or humidity prints as ____), and the chambers used.",
        "Report Content - the layout (picked from the test), the report title, Table 02 (EUT details), Table 03 (tests conducted, one row per test or batch), the notes under Table 03 and your own extra tables (Table 04, 05 ...).",
        "Photos - upload them into their place: Before test, Test setup, X / Y / Z axis, During test, After test. Sample wise reports group them by sample or batch. Half-size photos print two side by side; set a photo to full size to print it alone, full width. Add a caption under a photo if needed.",
        "Logo & Graphs - the customer's logo (from the Customers page, or upload one for this report), and the graphs and test documents: pictures, or Word files from the vibration controller, which go into the report exactly as they are. Each can be portrait or landscape. Make from data draws a graph from a data logger / chamber CSV or Excel file.",
        "Logo & Graphs - Test data tables: the TEST DESCRIPTION and UNITS UNDER TEST tables printed before the graphs (one per batch). They are filled from the job card; type over anything to change it for this report. Reset fills a table from the job card again.",
        "Review - a summary of everything before the draft is made.",
        "The live preview on the right shows the report as it is being typed, Word files of the vibration controller included. For a large report press Refresh to update it.",
      ],
    },
    {
      heading: "3. Make the draft - and update it",
      points: [
        "Generate the draft makes the Word report (marked DRAFT) and saves it in Lab Bee as a draft version.",
        "To change a draft that is already saved: open the builder again (Open report), change what is needed and press Update draft vN. The same version is replaced - no extra drafts.",
        "Tick Save as a new version to keep the current version as it is and make the next one (e.g. to keep what the reviewer saw).",
        "A new version is always made once the draft went to the customer, or when the latest version is a Word file uploaded by hand, so what the customer received and anyone's Word edits are never overwritten.",
        "Small changes can also be made in Word: download the draft, edit it, and upload it on the report's page with Upload a Word version. That makes a new version. Note: generating again from the builder does not include edits made only in Word.",
      ],
    },
    {
      heading: "4. Editing the downloaded Word file",
      points: [
        "Lab Bee does not lock the file. If Word shows a yellow bar \"Protected View\", click Enable Editing (or right-click the file > Properties > Unblock).",
        "Pages start with ordinary page breaks: click at the end of the line before the gap and press Delete to join two pages.",
        "Photos sit in a borderless table, two to a row. Drag a photo, or cut and paste it, into another cell to move it. Right-click > Wrap Text > In Front of Text frees a single photo, but it then stays where it is when the text above it changes.",
        "The DRAFT mark is a Word watermark; the final is made without it.",
      ],
    },
    {
      heading: "5. Review, customer and final",
      points: [
        "Prepared - send the latest version for review (Quality team / Lab Manager), or skip the review (anyone can, giving the reason; the reviewers are told).",
        "Returned by reviewer - correct the report (update the draft, or upload a corrected Word version) and send it for review again.",
        "Reviewed - send the draft to the customer and mark it sent. Then record their answer: accepted, or changes asked for (then a new draft version is made).",
        "Final - after the customer accepts and Accounts mark the job card OK (payment / PO): 1. Make the final Word (signatures, names, NABL mark and final issue date are put in, the DRAFT mark taken out), 2. check it, save it as PDF in Word and upload the PDF. The customer link and its QR code are made for that PDF.",
        "A final can be re-issued with a reason; the earlier issue stays on record.",
      ],
    },
    {
      heading: "6. Reports page (TS1 > Reports)",
      points: [
        "In progress - every report not yet issued, with its stage and who it waits for (reports team, Quality, customer or Accounts). Click a report for its page: versions, history, upload and final steps.",
        "Issued - final reports, their PDFs, customer links and QR codes.",
        "Settings: Report checks (what must be ticked before the final), Signatories (names and designations printed for Prepared / Reviewed / Authorized), Report images (the lab logo by date) and Teams & due dates.",
      ],
    },
    {
      heading: "Good to know",
      points: [
        "Start over (in the builder) forgets what was typed and starts again from the job card. Photos and graphs stay.",
        "A report number used on another test gets a warning: it is usually a typing slip.",
        "Batch reports: each batch gets its own photos, test data table and graphs, in the order of Table 03.",
        "The preview is a close copy of Word; page breaks can differ slightly. The downloaded Word file is the real report.",
      ],
    },
  ],
};

export const GRAPH_MAKER_HELP = {
  title: "Graph Maker",
  summary:
    "Draws a test graph from a data logger or chamber file (CSV or Excel) in the style of the lab's reports, and downloads it as a picture. In the report builder, Logo & Graphs > Make from data does the same and adds the graph to the report directly.",
  sections: [
    {
      heading: "How to use it",
      points: [
        "Open the CSV or Excel file (for an Excel file with several sheets, pick the Sheet). Check the column used Along the bottom (date / time) and, if dates are read wrongly, Dates in the file.",
        "Pick the value columns to draw (temperature, humidity ...). The scale is automatic; set Lowest / Highest / Step to fix it.",
        "Add the titles if needed: above the graph, left side (e.g. Temperature (°C)) and bottom (e.g. Date & Time).",
        "Check the graph, then download it as a picture, or in the report builder press Add to the report.",
      ],
    },
  ],
};
