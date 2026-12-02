// Install or import the necessary packages
const path = require("path");
const envFile =
  process.env.NODE_ENV === "production"
    ? ".env.production"
    : ".env.development";
require("dotenv").config({ path: path.join(__dirname, envFile) });
const express = require("express"); //express is a framework of node.js
const bodyParser = require("body-parser"); // nodemon is used to update the data automatically
const mysql = require("mysql2"); // In order to interact with the mysql database.
const cors = require("cors"); // cors is used to access our backend API. In our react frontend side.
// CORS = Cross-Origin Resource Sharing ,
//it deals with requests made from one domain (origin) to another different domain (origin) via JavaScript.

const session = require("express-session"); // Import 'express-session' module to create user session
const MySQLStore = require("express-mysql-session")(session);
const cookieParser = require("cookie-parser"); // Import 'cookie-parser' module to create cookies for a logge in user

const createBackup = require("./Backup"); // Import the backup function
const fs = require("fs");

// const multer = require('multer');
// const fs = require('fs');

const http = require("http");
const https = require("https");
const socketIo = require("socket.io");

// create an express application::
const app = express();
// nginx (on this machine) passes the visitor's address in X-Forwarded-For: trust it from there only,
// so req.ip is the real visitor (the public report link's rate limit is per visitor)
app.set("trust proxy", "loopback");

// When behind Nginx (TLS terminated at the proxy), keep USE_HTTPS=false.
const useHttps = process.env.USE_HTTPS === "true";
const sslKeyPath = process.env.SSL_KEY_PATH;
const sslCertPath = process.env.SSL_CERT_PATH;

const serverOptions =
  useHttps && sslKeyPath && sslCertPath
    ? {
        key: fs.readFileSync(sslKeyPath),
        cert: fs.readFileSync(sslCertPath),
      }
    : null;

//create server instance
const server =
  useHttps && serverOptions
    ? https.createServer(serverOptions, app) // For deployment
    : http.createServer(app); // For development

const { requireLogin, originAllowed, blockActiveFile } = require("./access/requireLogin");

// Middleware to validate session on each request
const validateSession = (req, res, next) => {
  // Skip validation for public routes (login, register, password reset)
  const publicRoutes = [
    "/api/login",
    "/api/addUser",
    "/api/checkResetPasswordEmail",
    "/api/verifyOTP",
    "/api/resetPassword",
    "/api/getUserStatus",
    "/",
    "/api/testing",
    "/api/logout",
  ];

  // Feasibility public routes (token-protected, no session required)
  const isFeasibilityPublicRoute =
    req.path.startsWith("/api/feasibility/validate-token/") ||
    req.path.startsWith("/api/feasibility/status/") ||
    req.path === "/api/feasibility/submit" ||
    // the customer's report link / QR code (token-protected)
    req.path.startsWith("/api/public/reports/");

  if (isFeasibilityPublicRoute) return next();

  if (publicRoutes.includes(req.path)) {
    return next();
  }

  if (!req.sessionID) return next();

  const sqlCheckSession = `
    SELECT revoked, expires_at
    FROM active_users_session
    WHERE session_id = ?
  `;

  db.query(sqlCheckSession, [req.sessionID], (err, results) => {
    if (err || results.length === 0) return next();

    const session = results[0];

    // Check if revoked or expired
    if (
      session.revoked === 1 ||
      (session.expires_at && new Date(session.expires_at) < new Date())
    ) {
      req.session.destroy();
      return res
        .status(401)
        .json({ message: "Session expired or revoked", sessionInvalid: true });
    }

    next();
  });
};

///Make the app.connection available to the socket.io servers:
const io = socketIo(server, {
  cors: {
    origin: (origin, callback) => callback(null, originAllowed(origin)),
    methods: ["GET", "POST", "DELETE", "PUT"],
    credentials: true,
  },
});

let labbeeUsers = {};

io.on("connection", (socket) => {
  socket.on("user_connected", (user) => {
    // labbeeUsers[socket.id] = user;
    // Store the user's name, department, and role
    labbeeUsers[socket.id] = {
      name: user.username,
      department: user.department,
      role: user.userRole,
    };

    // console.log("Current connected users:", labbeeUsers);
  });

  socket.on("user_disconnected", () => {
    if (labbeeUsers[socket.id]) {
      delete labbeeUsers[socket.id];
      // console.log("Current connected users:", labbeeUsers); // Log the current state of labbeeUsers
    }
  });

  socket.on("disconnect", () => {
    if (labbeeUsers[socket.id]) {
      delete labbeeUsers[socket.id];
      // console.log("Current connected users:", labbeeUsers); // Log the current state of labbeeUsers
    }
  });
});

app.use(
  cors((req, callback) =>
    callback(null, {
      origin: originAllowed(req.header("Origin"), req.headers.host),
      methods: ["POST", "GET", "DELETE", "PUT"],
      credentials: true,
    }),
  ),
);

// const corsOption = {
//   origin: [`http://192.168.68.162:3000`],
//   credentials: true,
//   methods: ["GET", "POST", "PUT", "DELETE"],
// };
// app.use(cors(corsOption));

app.use(express.json({ limit: "50mb" })); // same limit as below (the first parser wins)
app.use(bodyParser.urlencoded({ extended: true }));

// app.use(express.urlencoded({ extended: false })); // To handle the form data
// app.use(express.urlencoded({ extended: true })); // To handle the form data (working fine)

app.use(express.urlencoded({ extended: false })); // To handle the form data

app.use(express.json({ limit: "50mb" })); // for JSON requests
app.use(express.urlencoded({ limit: "50mb", extended: true })); // for URL-encoded requests

app.use(cookieParser());

const sessionStore = new MySQLStore({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  clearExpired: true, // automatically delete expired sessions
  checkExpirationInterval: 15 * 60 * 1000, // check every 15 minutes
  expiration: 540 * 60 * 1000, // match cookie maxAge (9 hours)
  createDatabaseTable: true, // auto-create sessions table if missing
  connectionLimit: 3,
  schema: {
    tableName: "user_sessions",
    columnNames: {
      session_id: "session_id",
      expires: "expires",
      data: "data",
    },
  },
});

app.use(
  session({
    // Without SESSION_SECRET in production: a random one, so everyone logs in again after a restart
    secret:
      process.env.SESSION_SECRET ||
      (process.env.NODE_ENV === "production" ? require("crypto").randomBytes(32).toString("hex") : "secret"),
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    cookie: {
      secure: !!(useHttps && serverOptions), // only when this server itself runs HTTPS
      httpOnly: true,
      sameSite: "lax",
      maxAge: 540 * 60 * 1000, // 9 hours
    },
  }),
);

if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
  console.warn("SESSION_SECRET is not set: using a random one, so users must log in again after every restart.");
}

// Apply validateSession AFTER session middleware
app.use(validateSession);
app.use(requireLogin);

// app.use("./FilesUploaded", express.static("FilesUploaded"))
app.use(
  "/FilesUploaded",
  express.static(path.join(__dirname, "FilesUploaded"), { setHeaders: blockActiveFile }),
);

// Get all the connections from the db
const {
  createUsersTable,
  createActiveUsersSessionTable,
  createOtpStorageTable,
  createPasswordResetAttemptsTable,
  createBEAQuotationsTable,
  createChamberCalibrationTable,
  createCustomerDetailsTable,
  createItemSoftModulestable,
  createTestsListTable,
  createReliabilityTasksTable,
  createReliabilityTasksDetailsTable,

  createJobcardsTable,
  createAttachmentsTable,
  createEutDetailsTable,
  createJobcardTestsTable,
  createTestDetailsTable,
  createTS1JobCardAuditTrailTable,
  createEMIJobCardAuditTrailTable,
  createChambersForSlotBookingTable,
  createSlotBookingTable,
  createPoStatusTable,
  createNotificationsTable,

  createEMIJobcardsTable,
  createEMIJobcardsEUTTable,
  createEMIJobcardsTestsTable,
  createEMIJobcardsTestsDetailsTable,
  createEMISLotBookingTable,
  createEMICalibrationsTable,
  createEMITestsTable,
  createEMITestStandardsTable,
  createEMIStandardAndTestMappingTable,

  createTestCategoryTable,
  createTestNamesTable,
  createChambersListTable,
  createTestAndChamberMappingTable,

  createProjectsTable,
  createProjectTasksTable,
  createProjectSprintsTable,
  createProjectRetrospectiveTable,
  createProjectTaskLogsTable,

  createInvoiceDataTable,

  createFileAccessLogTable,
} = require("./database_tables");

const {
  createFeasibilityLinkTokensTable,
  createFeasibilityRequestsTable,
  createFeasibilityRequestTestsTable,
  createTS1ChamberSpecTable,
  createTS1TestPricingTable,
  createInboundEmailsTable,
  migrateFeasibilityForEmailIntake,
  migrateMasterData,
} = require("./FeasibilityAutomation/feasibility_tables");

//Get db connection from the db.js file
const { db } = require("./db");

// Establish a connection with the database and to use the tables:
db.getConnection(function (err, connection) {
  if (err) {
    console.error("Error connecting to the database", err);
    return;
  }

  // call the table creating functions here:
  createUsersTable();
  createActiveUsersSessionTable();
  createOtpStorageTable();
  createPasswordResetAttemptsTable();
  createBEAQuotationsTable();
  createChamberCalibrationTable();
  createCustomerDetailsTable();
  createItemSoftModulestable();
  createTestsListTable();

  createReliabilityTasksTable();
  createReliabilityTasksDetailsTable();

  createJobcardsTable();
  createAttachmentsTable();
  createEutDetailsTable();
  createJobcardTestsTable();
  createTestDetailsTable();
  createTS1JobCardAuditTrailTable();
  createEMIJobCardAuditTrailTable();

  createChambersForSlotBookingTable();
  createSlotBookingTable();
  createPoStatusTable();

  createNotificationsTable();

  createEMIJobcardsTable();
  createEMIJobcardsEUTTable();
  createEMIJobcardsTestsTable();
  createEMIJobcardsTestsDetailsTable();
  createEMISLotBookingTable();
  createEMICalibrationsTable();
  createEMITestsTable();
  createEMITestStandardsTable();
  createEMIStandardAndTestMappingTable();

  createTestCategoryTable();
  createTestNamesTable();
  createChambersListTable();

  createTestAndChamberMappingTable();

  createProjectsTable();
  createProjectTasksTable();
  createProjectSprintsTable();
  createProjectRetrospectiveTable();
  createProjectTaskLogsTable();

  createInvoiceDataTable();

  createFileAccessLogTable();

  // Feasibility Automation tables:
  createFeasibilityLinkTokensTable();
  createFeasibilityRequestsTable();
  createFeasibilityRequestTestsTable();
  createTS1ChamberSpecTable();
  createTS1TestPricingTable();
  createInboundEmailsTable();
  migrateFeasibilityForEmailIntake(); // also creates feasibility_request_euts
  migrateMasterData(); // NABL scope, certificates, test types

  connection.release(); // Release the connection back to the pool when done
});

// backend connection of users API's from 'UsersData' page:
const { usersDataAPIs } = require("./UsersData");
usersDataAPIs(app, io, labbeeUsers);

// backend connection from 'BEAQuotationsTable' page:
const { mainQuotationsTableAPIs } = require("./BEAQuotationsTable");
mainQuotationsTableAPIs(app, io, labbeeUsers);

// backend connection from 'BEAQuotationsTable' page:
const { chambersAndCalibrationAPIs } = require("./ChambersAndCalibrationAPI");
chambersAndCalibrationAPIs(app);

// backend connection from 'AddCustomerDetails' page:
const { customerDetailsAPIs } = require("./CustomerDetails");
customerDetailsAPIs(app);
const { customerLogosAPIs } = require("./CustomerLogos");
customerLogosAPIs(app);

// backend connection of ItemSoftModules API's from 'ItemSoftModules' page:
const { itemSoftModulesAPIs } = require("./ItemSoftModules");
itemSoftModulesAPIs(app);

// backend connection of TS1_Tests List API's from 'EnvitestsList' page:
const { ts1TestsListAPIs } = require("./EnvitestsList");
ts1TestsListAPIs(app);

// backend connection of reliability_tasks List API's from 'ReliabilityTasksList' page:
const { reliabilityTasksListAPIs } = require("./ReliabilityTasksList");
reliabilityTasksListAPIs(app);

// backend connection of jobcard data API's from 'JobcardBackend' page
const { jobcardsAPIs } = require("./JobcardBackend");
jobcardsAPIs(app, io, labbeeUsers);

// backend connection of slotbooking data API's from 'slotbookingBackend' page
const { slotBookingAPIs } = require("./slotbookingBackend");
slotBookingAPIs(app, io, labbeeUsers);

// backend connection of po_invoice data API's from 'PoInvoiceBackend' page
const { poInvoiceBackendAPIs } = require("./PoInvoiceBackend");
poInvoiceBackendAPIs(app);

//Backend connection of EMI/EMC jobcards API's from 'EMIBackend' page
const { emiJobcardsAPIs } = require("./EMIBackend");
emiJobcardsAPIs(app, io, labbeeUsers);

const { emiTestNamesAndStandardsAPIs } = require("./EMITestAndStandardsAPI");
emiTestNamesAndStandardsAPIs(app, io, labbeeUsers);

// backend connection to acess the notifications:
const { notificationsAPIs } = require("./notifications");
notificationsAPIs(app, io, labbeeUsers);

// backend connection to acess the test category, test names and chambers list:
const { TestsAndChambersUpdateAPIs } = require("./TestsAndChambersUpdateAPI");
TestsAndChambersUpdateAPIs(app, io, labbeeUsers);

//backend connection to acess the project tasks:
const { projectManagementAPIs } = require("./projectManagementAPI");
projectManagementAPIs(app, io, labbeeUsers);

//backend connection to access files from the server:
const { fileStorageAPIs } = require("./fileStorageAPIs");
fileStorageAPIs(app, io, labbeeUsers);

//backend connection to access the openai APIs:
const { openaiAPIs } = require("./OpenaiAPI");
openaiAPIs(app, io, labbeeUsers);

// An enquiry route called without an id (e.g. while a dialog closes) answers 400
// instead of reaching MySQL as "WHERE id = NaN"
const MISSING_ENQUIRY_ID = /^\/api\/(enquiries|feasibility\/requests)\/(undefined|null|NaN)(\/|$)/;
app.use((req, res, next) =>
  MISSING_ENQUIRY_ID.test(req.path) ? res.status(400).json({ error: "Enquiry id missing" }) : next(),
);

// Departments, roles and side-menu access; also checks every enquiry route
// (department's enquiries only, quotes only by departments that create them)
const { accessAPIs } = require("./access/AccessAPI");
accessAPIs(app);

// Feasibility Automation APIs:
const { feasibilityAPIs } = require("./FeasibilityAutomation/FeasibilityAPI");
feasibilityAPIs(app);

const { intakeAPIs } = require("./FeasibilityAutomation/IntakeAPI");
intakeAPIs(app);

// Administration only: Claude usage / credits and the Claude vs local model comparison
const { aiAdminAPIs } = require("./FeasibilityAutomation/AiAdminAPI");
aiAdminAPIs(app);

// Enquiry workflow notifications (bell + live "rfq_notification")
const { initEnquiryNotifications } = require("./FeasibilityAutomation/enquiry/notify");
initEnquiryNotifications(io, labbeeUsers);

const { chamberSpecsAPIs } = require("./FeasibilityAutomation/ChamberSpecsAPI");
chamberSpecsAPIs(app);

const { testPricingAPIs } = require("./FeasibilityAutomation/TestPricingAPI");
testPricingAPIs(app);

// How the chamber hours of each test type are worked out
const { testDurationsAPIs } = require("./FeasibilityAutomation/TestDurationsAPI");
testDurationsAPIs(app);

const { labScopeAPIs } = require("./FeasibilityAutomation/LabScopeAPI");
labScopeAPIs(app);

const { testTypesAPIs } = require("./FeasibilityAutomation/TestTypesAPI");
testTypesAPIs(app);

const { testNameLinksAPIs } = require("./FeasibilityAutomation/TestNameLinksAPI");
testNameLinksAPIs(app);

// Standards library (PDFs in Org Documents → Standards)
const { standardsAPIs } = require("./FeasibilityAutomation/standards/StandardsAPI");
standardsAPIs(app);

// Ask Lab Bee (beta): chat with the local model on this server (Administration
// only until the menu is given to others in Users & Access)
const { assistantAPIs } = require("./assistant/AssistantAPI");
assistantAPIs(app);

//Backend connection to acess bea_marketing_APIs:
const {
  beaMarketingContentAPIs,
} = require("./BEA_Marketing/beaMarketingContentsAPI");
beaMarketingContentAPIs({ app, io, labbeeUsers });

// DOCX → PDF conversion via LibreOffice:
const { convertToPdfAPIs } = require("./convertToPdfAPI");
convertToPdfAPIs(app);

/// Code to get backup of only database in .sql format:
///Data Backup function:
//Backend API route address to fetch the data backup:
// app.get("/api/downloadDataBackup", (req, res) => {
//   createBackup((error, backupFile) => {
//     if (error) {
//       console.error("Backup failed:", error);
//       return res.status(500).send("Error creating backup");

//     }

//     res.download(backupFile, (err) => {
//       if (err) {
//         console.error(`Error sending file: ${err.message}`);
//         res.status(500).send("Error sending file");
//       }
//       console.log("Backup successfully created:", backupFile);
//       // Optionally, delete the file after download
//       fs.unlinkSync(backupFile);
//     });
//   });
// });

/// Code to get backup of database in .sql format and attachments in .zip format:
app.get("/api/downloadDataBackup", async (req, res, next) => {
  // The whole database and all attachments: Administration only
  try {
    const me = await require("./access/accessControl").accessOf(req.session?.user_id);
    if (!me?.isAdmin) return res.status(403).send("Only Administration can download the backup");
    next();
  } catch (err) {
    next(err);
  }
}, (req, res) => {
  createBackup((error, backupFile) => {
    if (error) {
      console.error("Backup failed:", error);
      return res.status(500).send("Error creating backup");
    }

    res.download(backupFile, (err) => {
      if (err) {
        console.error(`Error sending file: ${err.message}`);
        return res.status(500).send("Error sending file");
      }
      console.log("Backup successfully created and sent:", backupFile);
      fs.unlink(backupFile, (unlinkErr) => {
        if (unlinkErr) {
          console.error(`Error deleting file: ${unlinkErr.message}`);
        } else {
          console.log("Backup file deleted:", backupFile);
        }
      });
    });
  });
});

// Check wheteher connection is established between
app.get("/", (req, res) => {
  res.send("Hello Welcome to Labbee...");
});

// const PORT = 4002; //For deploymentt
const PORT = process.env.PORT || 4001;

app.get("/api/testing", (req, res) => {
  res.send("Backend is up and running...");
});

// Global Express error handler — catches errors passed via next(err) from any route
app.use((err, req, res, next) => {
  const timestamp = new Date().toISOString();
  console.error("=".repeat(60));
  console.error(`[EXPRESS ERROR] ${timestamp}`);
  console.error(`Route  : ${req.method} ${req.originalUrl}`);
  console.error(`Body   : ${JSON.stringify(req.body)}`);
  console.error(`Message: ${err.message}`);
  console.error(`Stack  :\n${err.stack}`);
  console.error("=".repeat(60));
  if (!res.headersSent) {
    res.status(err.status || 500).json({ error: "Internal server error" });
  }
});

process.on("uncaughtException", (err) => {
  const timestamp = new Date().toISOString();
  console.error("=".repeat(60));
  console.error(`[uncaughtException] ${timestamp}`);
  console.error(`Message: ${err.message}`);
  console.error(`Stack  :\n${err.stack}`);
  console.error("=".repeat(60));
});

process.on("unhandledRejection", (reason) => {
  const timestamp = new Date().toISOString();
  console.error("=".repeat(60));
  console.error(`[unhandledRejection] ${timestamp}`);
  console.error(
    `Reason : ${reason instanceof Error ? reason.message : reason}`,
  );
  if (reason instanceof Error) {
    console.error(`Stack  :\n${reason.stack}`);
  }
  console.error("=".repeat(60));
});

server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

// Scheduled reading of the RFQ mailbox (off unless EMAIL_INTAKE_ENABLED=true)
const { startEmailIntake } = require("./FeasibilityAutomation/intake/intakeScheduler");
startEmailIntake().catch((err) => console.error("[email-intake] failed to start:", err.message));
