import { useState, useEffect, useContext, useCallback, useMemo } from "react";
import {
  Box,
  Typography,
  Container,
  TextField,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  IconButton,
  Tooltip,
  Grid,
  InputLabel,
  MenuItem,
  FormControl,
  Select,
  Autocomplete,
  Divider,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from "@mui/material";
// LoadingButton removed - using manual implementation instead
import axios from "axios";
import moment from "moment"; // To convert the date into desired format
import { ToWords } from "to-words";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import { styled } from "@mui/material/styles";

import AddIcon from "@mui/icons-material/Add";
import RemoveIcon from "@mui/icons-material/Remove";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { serverBaseAddress } from "../Pages/APIPage";
import DocToPdf from "./DocToPdf";
import { UserContext } from "../Pages/UserContext";
import { DatePicker, LocalizationProvider } from "@mui/x-date-pickers";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import dayjs from "dayjs";
import { rfqReference } from "../test_feasibility_automation/rfqInboxHelpers";

const StyledTableRow = styled(TableRow)(({ theme }) => ({
  "&:nth-of-type(odd)": {
    backgroundColor: theme.palette.action.hover,
  },
  // hide last border
  "&:last-child td, &:last-child th": {
    border: 0,
  },
}));

export default function Quotation() {
  const navigate = useNavigate();

  let initialCompanyName = "";
  let initialToCompanyAddress = "";
  let initialCustomerID = "";
  let initialCustomerReferance = "";
  let initialKindAttention = "";
  let initialProjectName = "";
  let initialCustomerEmail = "";
  let initialCustomerContactNumber = "";

  let defTestDescription = "";
  let defSacNo = "";
  let defDuration = "";
  let defUnit = "";
  let defPerUnitCharge = "";
  let defAmount = "";

  const initialTableData = [
    {
      id: 1,
      slno: 1,
      testDescription: defTestDescription,
      sacNo: defSacNo,
      duration: defDuration,
      unit: defUnit,
      perUnitCharge: defPerUnitCharge,
      amount: defAmount,
      module_id: 0,
    },
  ];

  const [modules, setModules] = useState([]);
  const [tableData, setTableData] = useState(initialTableData);

  const [companyName, setCompanyName] = useState(initialCompanyName);
  const [toCompanyAddress, setToCompanyAddress] = useState(
    initialToCompanyAddress,
  );
  const [kindAttention, setKindAttention] = useState(initialKindAttention);
  const [customerId, setCustomerId] = useState(initialCustomerID);
  const [customerEmail, setCustomerEmail] = useState(initialCustomerEmail);
  const [customerContactNumber, setCustomerContactNumber] = useState(
    initialCustomerContactNumber,
  );
  const [customerReferance, setCustomerreferance] = useState(
    initialCustomerReferance,
  );
  const [projectName, setProjectName] = useState(initialProjectName);
  const [quoteCategory, setQuoteCategory] = useState("Environmental Testing");
  const [quoteVersion, setQuoteVersion] = useState("");
  const [quotationIdString, setQuotationIDString] = useState("");
  const [editId, setEditId] = useState("");
  const formattedDate = moment(new Date()).format("YYYY-MM-DD");
  const [selectedDate, setSelectedDate] = useState(formattedDate);
  const [catCode, setCatCode] = useState("TS1");
  // eslint-disable-next-line no-unused-vars
  const [updatingQuote, setUpdatingQuote] = useState(false);
  const [existingQuoteId, setExistingQuoteId] = useState("");

  // State variable to set the user name:

  const [isTotalDiscountVisible, setIsTotalDiscountVisible] = useState(false);

  const [originalTaxableAmount, setOriginalTaxableAmount] = useState(0);
  const [taxableAmount, setTaxableAmount] = useState(0);
  const [discountAmount, setDiscountAmount] = useState("");
  const [totalAmountWords, setTotalAmountWords] = useState("");
  // eslint-disable-next-line no-unused-vars
  const [totalAmountAfterDiscount, setTotalAmountAfterDiscount] = useState(0);

  const { id } = useParams("id");
  // Opened from an enquiry's draft quote: /quotation?rfq=12
  const [searchParams] = useSearchParams();
  const rfqId = !id ? parseInt(searchParams.get("rfq")) || null : null;
  const [rfqRef, setRfqRef] = useState(""); // RFQ/DDMMYYYY/NN, from the draft quote

  const [companyIdList, setCompanyIdList] = useState([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState("");

  const { loggedInUser } = useContext(UserContext);
  const [quotationCreatedBy, setQuotationCreatedBy] = useState("");

  //Use effect to set the quote created by:
  useEffect(() => {
    if (loggedInUser) {
      setQuotationCreatedBy(loggedInUser);
    }
  }, [loggedInUser]);

  // UseEffect to set the quotation data during update of the quotation:
  useEffect(() => {
    if (id) {
      setUpdatingQuote(true);
      axios.get(`${serverBaseAddress}/api/quotation/` + id).then((result) => {
        if (!result.data?.[0]) {
          toast.error("This quotation was not found. It may have been deleted.");
          return;
        }
        setCompanyName(result.data[0].company_name);
        setQuotationIDString(result.data[0].quotation_ids);
        setToCompanyAddress(result.data[0].company_address);
        setCustomerId(result.data[0].customer_id);
        setCustomerEmail(result.data[0].customer_email);
        setCustomerContactNumber(result.data[0].customer_contact_number);
        setCustomerreferance(result.data[0].customer_referance);
        setSelectedDate(
          moment(result.data[0].quote_given_date).format("YYYY-MM-DD"),
        );
        setKindAttention(result.data[0].kind_attention);
        setProjectName(result.data[0].project_name);
        setTotalAmountWords(result.data[0].total_taxable_amount_in_words);
        setEditId(result.data[0].id);
        setQuoteCategory(result.data[0].quote_category);
        setQuoteVersion(result.data[0].quote_version);
        let lines = [];
        try {
          lines = JSON.parse(result.data[0].tests || "[]");
        } catch (e) {
          lines = [];
        }
        setTableData(Array.isArray(lines) ? lines : []);

        setExistingQuoteId(result.data[0].quotation_ids);
      })
      .catch(() => toast.error("The quotation could not be loaded. Go back and try again."));
    }

    //Fetch companyIds from the table in order to autofill the data:
    axios.get(`${serverBaseAddress}/api/getCompanyIdList`).then((result) => {
      const sorted = [...result.data].sort((a, b) =>
        a.company_name.localeCompare(b.company_name)
      );
      setCompanyIdList(sorted);
    });

    //Fetch item soft modules list from the table :
    axios.get(`${serverBaseAddress}/api/getItemsoftModules/`).then((result) => {
      setModules(result.data);
    });

    // Set initial quotation ID when the component mounts
    // setInitialQuotationId(initialCompanyName);
  }, [id, initialCompanyName]);

  // Pre-fill a new quotation from an enquiry's draft quote (customer and test lines)
  useEffect(() => {
    if (!rfqId) return;
    axios
      .get(`${serverBaseAddress}/api/enquiries/${rfqId}/draft-quote`)
      .then(async ({ data }) => {
        const { request, draft } = data;
        if (request) setRfqRef(rfqReference(request));
        if (!draft) {
          toast.warning("This enquiry has no draft quote yet");
          return;
        }
        const c = draft.customer || {};
        if (c.company_id) {
          try {
            const res = await axios.get(`${serverBaseAddress}/api/getCompanyDetails/` + c.company_id);
            const m = res.data[0] || {};
            setSelectedCompanyId(c.company_id);
            setToCompanyAddress(m.company_address || c.company_address || "");
            setCustomerreferance(m.customer_referance || "");
          } catch (err) {
            console.error(err);
          }
        } else {
          setToCompanyAddress(c.company_address || "");
        }
        setCompanyName(c.company_name || "");
        setCustomerId((c.company_id || "").toUpperCase());
        setKindAttention(c.kind_attention || "");
        setCustomerEmail(c.email || "");
        setCustomerContactNumber(c.phone || "");
        if (request.customer_reference) setCustomerreferance(request.customer_reference);
        setProjectName(request.email_subject || `Enquiry ${rfqReference(request)}`);
        const ts2Only = String(request.departments || "") === "TS2";
        setQuoteCategory(ts2Only ? "EMI & EMC" : "Environmental Testing");
        setCatCode(ts2Only ? "TS2" : "TS1");
        setSelectedDate(formattedDate);
        setTableData(
          draft.lines.map((l, i) => ({
            id: i + 1,
            slno: i + 1,
            testDescription: l.testDescription || "",
            sacNo: l.sacNo || "",
            duration: l.duration ?? "",
            unit: l.unit || "",
            perUnitCharge: l.perUnitCharge ?? "",
            amount: l.amount ?? "",
            module_id: 0,
          })),
        );
        const toCheck = draft.lines.filter((l) => l.problems.length).length;
        toast.info(
          `Filled from the draft quote of ${rfqReference(request)}.${toCheck ? ` ${toCheck} line(s) need checking (see the enquiry's Quote tab).` : ""}${c.company_id ? "" : " New customer: save it in the enquiry's Quote tab (or choose the company here) before saving."}`,
          { autoClose: 9000 },
        );
      })
      .catch(() => toast.error("Couldn't load the draft quote"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rfqId]);

  // To prefill the primary company details on selecting company name:
  const prefillTextFields = (selectedCompanyId) => {
    if (selectedCompanyId) {
      axios
        .get(`${serverBaseAddress}/api/getCompanyDetails/` + selectedCompanyId)
        .then((result) => {
          setCompanyName(result.data[0].company_name);
          setToCompanyAddress(result.data[0].company_address);
          setKindAttention(result.data[0].contact_person);
          setCustomerEmail(result.data[0].customer_email);
          setCustomerContactNumber(result.data[0].customer_contact_number);
          setCustomerreferance(result.data[0].customer_referance);
          if (id) {
            // an existing quotation keeps its date; its number gets the new company ID
            setCompanyIdOf(result.data[0].company_id || "");
          } else {
            setCustomerId(result.data[0].company_id);
            setSelectedDate(formattedDate);
          }
        })
        .catch((error) => {
          console.log(error);
        });
    }
  };

  // Function to add the new row on clicking plus btn:
  const addRow = () => {
    const newRow = {
      id:
        tableData.length > 0
          ? Math.max(...tableData.map((row) => row.id || 0)) + 1
          : 1,
      slno: tableData.length + 1,
      testDescription: defTestDescription,
      sacNo: defSacNo,
      duration: defDuration,
      unit: defUnit,
      perUnitCharge: defPerUnitCharge,
      amount: defAmount,
    };
    setTableData([...tableData, newRow]);
  };

  // Function to remove the new row on clicking minus btn:
  const removeRow = (id) => {
    const updatedData = tableData
      .filter((row) => row.id !== id)
      .map((row, index) => ({
        ...row,
        slno: index + 1, // Reassign slno based on new index
      }));
    setTableData(updatedData);
  };

  const handleInputChange = (slno, field, value) => {
    const updatedData = tableData.map((row) =>
      row.slno === slno ? { ...row, [field]: value } : row,
    );
    setTableData(updatedData);
  };

  // The company ID, and on an existing quotation the company ID part of its number
  // (BEA/TS1/<company ID>/YYMMDD-NNN)
  const setCompanyIdOf = (value) => {
    const companyId = String(value || "").toUpperCase();
    if (id && existingQuoteId) {
      const parts = existingQuoteId.split("/");
      setExistingQuoteId([parts[0], parts[1], companyId, parts.at(-1)].join("/"));
    }
    setCustomerId(companyId);
  };

  // To handle company names field:
  const handleCompanyNameChange = (e) => setCompanyIdOf(e.target.value);

  // To get the selected date and Time
  const handleQuoteGivenDateChange = (newDate) => {
    try {
      const formattedQuoteGivenDate = newDate
        ? dayjs(newDate).format("YYYY-MM-DD")
        : null;
      setSelectedDate(formattedQuoteGivenDate);
    } catch (error) {
      console.error("Error formatting JC close date:", error);
    }
  };

  // Set initial quotation ID based on the company name
  // const setInitialQuotationId = (newCompanyName) => {
  //   const currentDate = new Date();
  //   const currentYear = currentDate.getFullYear().toString().slice(-2);
  //   const currentMonth = (currentDate.getMonth() + 1)
  //     .toString()
  //     .padStart(2, "0");
  //   const currentDay = currentDate.getDate().toString();
  //   // const dynamicQuotationIdString = `BEA/TS1/${newCompanyName}/${currentYear}${currentMonth}${currentDay}-001`;
  //   // setQuotationIDString(dynamicQuotationIdString);
  // };

  // To generate quotation ID dynamically based on the last saved quoataion ID:

  const generateDynamicQuotationIdString = useCallback(async () => {
    if (id) {
      setQuotationIDString(existingQuoteId);
    } else {
      const currentDate = new Date();

      const newQuoteDate = currentDate
        .toISOString()
        .split("T")[0]
        .replace(/-/g, "")
        .slice(2);
      let lastQuotationID = "";

      try {
        const response = await axios.get(
          `${serverBaseAddress}/api/getLatestQuotationID`,
        );

        if (response.status === 200) {
          lastQuotationID = response.data[0]?.quotation_ids;
        }
      } catch (error) {
        return;
      }
      let previousQuoteNumber = "";
      let newQuoteNumber = "";
      let newQuoteNumberStr = "";
      if (lastQuotationID) {
        // Extract year and month from the last quotation ID
        const lastDatePart = String(lastQuotationID.split("/").at(-1) || "").split("-")[0]; // Get YYMMDD part
        const lastYearStr = lastDatePart.slice(0, 2); // First 2 digits (YY)
        const lastMonthStr = lastDatePart.slice(2, 4); // Next 2 digits (MM)

        const currentYear = currentDate.getFullYear();
        const currentYearStr = currentYear.toString().slice(-2);
        const currentMonth = currentDate.getMonth() + 1;
        const currentMonthStr = currentMonth.toString().padStart(2, "0");

        // Reset quotation number only if year or month changes
        if (
          lastYearStr === currentYearStr &&
          lastMonthStr === currentMonthStr
        ) {
          // Same month and year - continue sequence
          // Split from the end to get the last part after the final dash
          const lastDashIndex = lastQuotationID.lastIndexOf("-");
          const serialNumberStr = lastQuotationID.substring(lastDashIndex + 1);
          previousQuoteNumber = parseInt(serialNumberStr);
          // Check if parseInt returned NaN and provide fallback
          if (isNaN(previousQuoteNumber)) {
            previousQuoteNumber = 0;
          }
          newQuoteNumber = previousQuoteNumber + 1;
          newQuoteNumberStr = newQuoteNumber.toString().padStart(3, "0");
        } else {
          // Different month or year - reset to 001
          newQuoteNumberStr = "001";
        }
      } else {
        // No previous quotation - start with 001
        newQuoteNumberStr = "001";
      }

      const newQuoteId = `BEA/${catCode}/${(customerId || "").toUpperCase()}/${newQuoteDate}-${newQuoteNumberStr}`;

      // Set the quotation ID after fetching the last ID
      setQuotationIDString(newQuoteId);
    }
  }, [id, existingQuoteId, catCode, customerId]);

  useEffect(() => {
    generateDynamicQuotationIdString();
  }, [quoteCategory, customerId, generateDynamicQuotationIdString]);

  // Function to create quotation with retry logic for duplicate ID handling
  const createQuotationWithRetry = async (formData, maxRetries = 3) => {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        // Generate fresh quotation ID for each attempt
        let freshQuotationId;

        // Fetch latest ID and generate new one
        const response = await axios.get(
          `${serverBaseAddress}/api/getLatestQuotationID`,
        );
        const lastQuotationID =
          response.data[0]?.quotation_ids || "BEA/TS//-000";

        const currentDate = new Date();
        const newQuoteDate = currentDate
          .toISOString()
          .split("T")[0]
          .replace(/-/g, "")
          .slice(2);

        let newQuoteNumber = 1;
        if (lastQuotationID && lastQuotationID !== "BEA/TS//-000") {
          const lastDatePart = String(lastQuotationID.split("/").at(-1) || "").split("-")[0]; // Get YYMMDD part
          const lastYearStr = lastDatePart.slice(0, 2); // First 2 digits (YY)
          const lastMonthStr = lastDatePart.slice(2, 4); // Next 2 digits (MM)

          const currentYearStr = currentDate.getFullYear().toString().slice(-2);
          const currentMonthStr = (currentDate.getMonth() + 1)
            .toString()
            .padStart(2, "0");
          // Split from the end to get the last part after the final dash
          const lastDashIndex = lastQuotationID.lastIndexOf("-");
          const serialNumberStr = lastQuotationID.substring(lastDashIndex + 1);
          const lastNumber = parseInt(serialNumberStr);

          // Continue sequence only if same month and year
          if (
            lastYearStr === currentYearStr &&
            lastMonthStr === currentMonthStr &&
            !isNaN(lastNumber)
          ) {
            newQuoteNumber = lastNumber + 1;
          }
        }

        const newQuoteNumberStr = newQuoteNumber.toString().padStart(3, "0");
        freshQuotationId = `BEA/${catCode}/${(customerId || "").toUpperCase()}/${newQuoteDate}-${newQuoteNumberStr}`;

        const submitResponse = await axios.post(
          `${serverBaseAddress}/api/quotation/` + editId,
          {
            ...formData,
            quotationIdString: freshQuotationId,
          },
        );

        // Update the state with successful ID
        setQuotationIDString(freshQuotationId);
        submitResponse.quotationId = freshQuotationId;
        return submitResponse; // Success!
      } catch (error) {
        // Check if it's a duplicate ID error
        if (
          error.response?.status === 409 ||
          error.response?.data?.code === "DUPLICATE_ID" ||
          (error.response?.status === 500 &&
            error.response?.data?.sqlMessage?.includes("quotation_ids"))
        ) {
          console.log(
            `Attempt ${attempt + 1}: Duplicate ID detected, retrying...`,
          );
          // Small random delay to reduce collision probability
          await new Promise((resolve) =>
            setTimeout(resolve, 100 + Math.random() * 200),
          );
          continue; // Try again with new ID
        }
        throw error; // Other errors, don't retry
      }
    }
    throw new Error(
      "Failed to create quotation after multiple attempts due to ID conflicts",
    );
  };

  // To submit the data and store it in a database:
  const handleSubmitETQuotation = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);

    if (
      !quotationIdString ||
      !customerId ||
      !toCompanyAddress ||
      !selectedDate ||
      !customerId ||
      !customerEmail ||
      !customerReferance ||
      !kindAttention ||
      !projectName ||
      !quoteCategory ||
      !quotationCreatedBy ||
      !tableData
    ) {
      toast.error("Please enter all the fields..!");
      setIsSubmitting(false);
      return;
    }
    let isAtLeastOneRowIsFilled = false;
    // Check at least one row is filled completely or rlse give a error messgae:
    if (quoteCategory === "Item Soft") {
      isAtLeastOneRowIsFilled = tableData.some(
        (row) => row.module_id && row.amount,
      );
    }
    if (
      quoteCategory === "Reliability" ||
      quoteCategory === "Software" ||
      quoteCategory === "Others"
    ) {
      isAtLeastOneRowIsFilled = tableData.some(
        (row) => row.testDescription && row.amount,
      );
    }
    if (
      quoteCategory === "Environmental Testing" ||
      quoteCategory === "EMI & EMC"
    ) {
      isAtLeastOneRowIsFilled = tableData.some(
        (row) =>
          row.testDescription &&
          row.sacNo &&
          row.duration &&
          row.unit &&
          row.perUnitCharge &&
          row.amount,
      );
    }

    if (!isAtLeastOneRowIsFilled) {
      toast.error("Please enter atleast one row of the table.");
      setIsSubmitting(false);
      return;
    }

    try {
      const formData = {
        quotationIdString,
        companyName,
        toCompanyAddress,
        selectedDate,
        customerId,
        customerEmail,
        customerContactNumber,
        customerReferance,
        kindAttention,
        projectName,
        quoteCategory,
        quoteVersion,
        taxableAmount,
        totalAmountWords,
        quotationCreatedBy,
        // number cells are kept as typed while editing: saved as numbers, as before
        tableData: tableData.map((row) => {
          const out = { ...row };
          for (const k of ["duration", "perUnitCharge", "amount"]) {
            if (out[k] !== "" && out[k] !== null && out[k] !== undefined && !isNaN(Number(out[k]))) out[k] = Number(out[k]);
          }
          return out;
        }),
        loggedInUser,
      };

      let response;

      if (editId) {
        // Update existing quotation - no retry needed
        response = await axios.post(
          `${serverBaseAddress}/api/quotation/` + editId,
          formData,
        );
      } else {
        // Create new quotation - use retry logic
        response = await createQuotationWithRetry(formData);
      }

      if (response.status === 200) {
        toast.success(editId ? "Changes Saved" : "Quotation Added");
        // Made from an enquiry's draft: link the quotation to the enquiry, then offer the next steps
        if (rfqId && !editId && response.quotationId) {
          await axios
            .post(`${serverBaseAddress}/api/enquiries/${rfqId}/draft-quote/link`, {
              quotation_ids: response.quotationId,
              value: taxableAmount,
            })
            .catch(() => toast.warning("Quotation saved, but it couldn't be linked to the enquiry"));
          setIsSubmitting(false);
          setEnquiryNext({ quotationId: response.quotationId, dbId: response.data?.insertId, value: taxableAmount, followup: nextWorkingDay(3) });
          return;
        }
      }
    } catch (error) {
      console.error("Error submitting quotation:", error);
      if (error.message.includes("multiple attempts")) {
        toast.error(
          "Unable to create quotation due to system busy. Please try again.",
        );
      } else {
        const reason = error.response?.data?.error || error.response?.data?.message || error.response?.data?.sqlMessage;
        toast.error(`${editId ? "The changes could not be saved" : "The quotation could not be created"}${typeof reason === "string" ? `: ${reason}` : ""}`);
      }
      setIsSubmitting(false);
      return; // Don't navigate or clear form on error
    }

    setIsSubmitting(false);

    if (!editId) {
      handleCancelBtnIsClicked();
    }

    // Delay navigation to allow toast to display
    setTimeout(() => {
      navigate(-1); // Go back to previous page maintaining state
    }, 1500);
  };

  // To update the amount cells based on the hours and unit per charge cells:
  // Number cells keep the text as typed (so a cell can be emptied, or "1.5" typed); the
  // amount follows duration x per unit charge when both are numbers
  const handleCellChange = (rowIndex, columnName, value) => {
    const updatedData = tableData.map((row, i) => {
      if (i !== rowIndex - 1) return row;
      const next = { ...row, [columnName]: value };
      if (columnName === "duration" || columnName === "perUnitCharge") {
        const duration = parseFloat(next.duration);
        const perUnitCharge = parseFloat(next.perUnitCharge);
        if (!isNaN(duration) && !isNaN(perUnitCharge)) {
          next.amount = Math.round(duration * perUnitCharge * 100) / 100;
        }
      }
      return next;
    });
    setTableData(updatedData);
  };

  // Clear input fields when the "Cancel" button is clicked
  const handleCancelBtnIsClicked = () => {
    setCompanyName(initialCompanyName);
    setToCompanyAddress(initialToCompanyAddress);
    setCustomerId(initialCustomerID);
    setCustomerEmail(initialCustomerEmail);
    setCustomerContactNumber(initialCustomerContactNumber);
    setCustomerreferance(initialCustomerReferance);
    setKindAttention(initialKindAttention);
    setProjectName(initialProjectName);
    setTableData(initialTableData);

    //setQuotationIDString(quotationIdString);
    setIsTotalDiscountVisible(false);
    setTaxableAmount(0);
    setDiscountAmount(0);
    setTotalAmountAfterDiscount(0);
    setTotalAmountWords("");
    setSelectedCompanyId("");
    setQuoteVersion("");
  };

  //Indian rupees to words configuration
  const toWords = useMemo(
    () =>
      new ToWords({
        localeCode: "en-IN",
        converterOptions: {
          currency: true,
          ignoreDecimal: false,
          ignoreZeroCurrency: false,
          doNotAddOnly: false,
          currencyOptions: {
            // can be used to override defaults for the selected locale
            name: "Rupee",
            plural: "Rupees",
            symbol: "₹",
            fractionalUnit: {
              name: "Paisa",
              plural: "Paise",
              symbol: "",
            },
          },
        },
      }),
    [],
  );

  // Useeffect to calculate the total amount, to display that in word.
  useEffect(() => {
    const subtotal = tableData
      .map(({ amount }) => parseFloat(amount || 0))
      .reduce((sum, value) => sum + value, 0);

    // Apply the discount if it is visible
    const subTotalAfterDiscount = isTotalDiscountVisible
      ? subtotal - parseFloat(discountAmount || 0)
      : subtotal;

    // Save the original taxableAmount when it's not set yet
    if (originalTaxableAmount === 0) {
      setOriginalTaxableAmount(subTotalAfterDiscount);
    }

    setTaxableAmount(subtotal);
    setTotalAmountWords(toWords.convert(subTotalAfterDiscount).toUpperCase());
    setTotalAmountAfterDiscount(subTotalAfterDiscount);
  }, [
    tableData,
    originalTaxableAmount,
    isTotalDiscountVisible,
    discountAmount,
    toWords,
  ]);

  // Enhanced modern table styles
  const tableHeaderStyle = {
    "background": "linear-gradient(135deg, #1976d2 0%, #1565c0 100%)",
    "fontWeight": "bold",
    "& .MuiTableCell-root": {
      color: "white",
      fontWeight: 600,
      fontSize: "0.95rem",
      borderBottom: "2px solid rgba(255,255,255,0.1)",
      textAlign: "center",
    },
  };

  const tableCellStyle = {
    color: "white",
    minWidth: "150px",
    padding: "12px 16px",
    fontSize: "0.95rem",
    fontWeight: 500,
  };

  const tableSerialNumberCellStyle = {
    color: "white",
    fontWeight: 600,
    textAlign: "center",
  };

  const tableContainerStyle = {
    "overflowX": "auto",
    "borderRadius": 3,
    "border": "1px solid #e0e0e0",
    "boxShadow": "0 4px 12px rgba(0,0,0,0.1)",
    "& .MuiTable-root": {
      "& .MuiTableBody-root .MuiTableRow-root": {
        "&:hover": {
          backgroundColor: "#f5f5f5",
          cursor: "pointer",
        },
        "& .MuiTableCell-root": {
          borderBottom: "1px solid #e0e0e0",
          padding: "12px 16px",
        },
      },
    },
  };

  const [showPdfDialog, setShowPdfDialog] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Function to handle download action
  const handleDownloadQuote = () => {
    setShowPdfDialog(true); // Show the PDF generation dialog
  };

  // After saving a quotation made from an enquiry: download it, then mark the enquiry "Quote sent"
  const [enquiryNext, setEnquiryNext] = useState(null); // {quotationId, dbId, value, followup}
  const [pdfId, setPdfId] = useState(null);
  const [markingSent, setMarkingSent] = useState(false);
  const nextWorkingDay = (days) => {
    const d = moment();
    let left = days;
    while (left > 0) {
      d.add(1, "day");
      if (d.day() !== 0 && d.day() !== 6) left--;
    }
    return d.format("YYYY-MM-DD");
  };
  const leaveEnquiryNext = () => {
    setEnquiryNext(null);
    navigate(-1);
  };
  const markQuoteSent = async () => {
    setMarkingSent(true);
    try {
      await axios.post(`${serverBaseAddress}/api/enquiries/${rfqId}/actions/quote_sent`, {
        quotation_ref: enquiryNext.quotationId,
        quote_value: enquiryNext.value,
        next_followup_at: enquiryNext.followup,
      });
      toast.success(`${rfqRef || rfqReference(rfqId)} marked as Quote sent`);
      leaveEnquiryNext();
    } catch (err) {
      toast.error(err.response?.data?.error || "Couldn't mark the quote as sent");
    } finally {
      setMarkingSent(false);
    }
  };

  return (
    <div>
      <Grid
        item
        xs={12}
        md={6}
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: { xs: "center", md: "center" },
          mb: 2,
        }}
      >
        <Box sx={{ width: "100%" }}>
          <Divider sx={{ borderColor: "#e0e0e0", mb: 1 }}>
            <Typography
              variant="h4"
              sx={{
                color: "#003366",
                textAlign: "center",
              }}
            >
              {editId ? "Update Quotation" : "Create New Quotation"}
            </Typography>
          </Divider>
        </Box>
      </Grid>

      <form onSubmit={handleSubmitETQuotation}>
        <Card
          elevation={6}
          sx={{
            width: "100%",
            padding: "24px",
            overflow: "visible",
            borderRadius: 4,
            background: "linear-gradient(145deg, #ffffff 0%, #f8f9fa 100%)",
            border: "1px solid #e3f2fd",
            mb: 3,
          }}
        >
          <Grid container alignItems="center">
            <Grid
              item
              xs={12}
              md={6}
              sx={{ display: "flex", alignItems: "center" }}
            >
              <FormControl sx={{ width: { xs: "70%", md: "50%" } }}>
                <Autocomplete
                  disablePortal
                  autoHighlight
                  value={
                    companyIdList.find(
                      (c) => c.company_id === selectedCompanyId,
                    ) || null
                  }
                  onChange={(event, newValue) => {
                    const id = newValue ? newValue.company_id : "";
                    setSelectedCompanyId(id);
                    prefillTextFields(id);
                  }}
                  options={companyIdList}
                  getOptionLabel={(option) => option.company_name || ""}
                  isOptionEqualToValue={(option, value) =>
                    option.company_id === value.company_id
                  }
                  filterOptions={(options, { inputValue }) => {
                    const keyword = inputValue.toLowerCase();
                    return options
                      .filter((opt) =>
                        opt.company_name.toLowerCase().includes(keyword)
                      )
                      .sort((a, b) =>
                        a.company_name.localeCompare(b.company_name)
                      );
                  }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Select Company Data"
                      variant="outlined"
                    />
                  )}
                />
              </FormControl>
              <Tooltip title="Add New Company Data">
                <IconButton
                  size="large"
                  sx={{ ml: 1 }}
                  onClick={() => navigate("/quotation_essentials")}
                >
                  <AddIcon />
                </IconButton>
              </Tooltip>
            </Grid>
            <Grid
              item
              xs={12}
              md={6}
              sx={{ display: "flex", justifyContent: "flex-end" }}
            >
              <Card
                elevation={4}
                sx={{
                  background:
                    "linear-gradient(135deg, #1976d2 0%, #0d47a1 100%)",
                  color: "white",
                  p: 2,
                  borderRadius: 3,
                  textAlign: "center",
                  minWidth: { xs: "100%", md: "300px" },
                  boxShadow: "0 8px 32px rgba(25, 118, 210, 0.3)",
                }}
              >
                <Typography
                  variant="subtitle1"
                  sx={{
                    fontWeight: 300,
                    opacity: 0.9,
                    mb: 0.5,
                  }}
                >
                  {editId ? "Updating Quotation" : "New Quotation ID"}
                </Typography>
                <Typography
                  variant="h5"
                  sx={{
                    fontWeight: "bold",
                    letterSpacing: "0.5px",
                  }}
                >
                  {quotationIdString || "Generating..."}
                </Typography>
                {!editId && (
                  <Chip
                    label="NEW"
                    size="small"
                    sx={{
                      mt: 1,
                      backgroundColor: "#4caf50",
                      color: "white",
                      fontWeight: "bold",
                    }}
                  />
                )}
              </Card>
            </Grid>
          </Grid>
        </Card>

        <Card
          elevation={4}
          sx={{
            "paddingTop": "24px",
            "paddingBottom": "24px",
            "marginTop": "16px",
            "marginBottom": "16px",
            "borderRadius": 3,
            "background": "#ffffff",
            "border": "1px solid #f0f0f0",
            "&:hover": {
              elevation: 6,
              boxShadow: "0 8px 25px rgba(0,0,0,0.1)",
            },
          }}
        >
          <Grid container justifyContent="center" spacing={2}>
            <Grid item xs={12} md={6} elevation={4} sx={{ borderRadius: 3 }}>
              <Container
                component="span"
                margin={1}
                paddingright={1}
                elevation={11}
              >
                <Box>
                  <TextField
                    sx={{
                      "marginTop": "16px",
                      "marginBottom": "16px",
                      "marginLeft": "10px",
                      "borderRadius": 3,
                      "& .MuiOutlinedInput-root": {
                        // "borderRadius": 2,
                        "&:hover fieldset": {
                          borderColor: "#1976d2",
                        },
                        "&.Mui-focused fieldset": {
                          borderColor: "#1976d2",
                          borderWidth: "2px",
                        },
                      },
                      "& .MuiInputLabel-root.Mui-focused": {
                        color: "#1976d2",
                        fontWeight: 600,
                      },
                    }}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    label="Company Name"
                    fullWidth
                    variant="outlined"
                    autoComplete="on"
                  />
                  <div>
                    <TextField
                      sx={{
                        marginBottom: "16px",
                        marginLeft: "10px",
                        borderRadius: 3,
                      }}
                      label="To Address"
                      value={toCompanyAddress}
                      onChange={(e) => setToCompanyAddress(e.target.value)}
                      fullWidth
                      variant="outlined"
                      multiline={true}
                      rows={4}
                      autoComplete="on"
                    />
                  </div>
                  <div>
                    <TextField
                      sx={{
                        marginBottom: "16px",
                        marginLeft: "10px",
                        borderRadius: 3,
                      }}
                      value={kindAttention}
                      onChange={(e) => setKindAttention(e.target.value)}
                      label="Customer Name/Contact Person"
                      variant="outlined"
                      autoComplete="on"
                      fullWidth
                    />

                    <TextField
                      sx={{
                        marginBottom: "16px",
                        marginLeft: "10px",
                        borderRadius: 3,
                      }}
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      label="Customer Email Id"
                      fullWidth
                      variant="outlined"
                      autoComplete="on"
                    />
                  </div>
                </Box>
              </Container>
            </Grid>

            <Grid item xs={12} md={6} elevation={4} sx={{ borderRadius: 3 }}>
              <Container
                component="span"
                margin={1}
                paddingright={1}
                elevation={11}
              >
                <Box>
                  <div>
                    <TextField
                      sx={{
                        marginBottom: "16px",
                        marginTop: "16px",
                        marginRight: "10px",
                        borderRadius: 3,
                      }}
                      value={customerContactNumber}
                      onChange={(e) => setCustomerContactNumber(e.target.value)}
                      label="Customer Contact Number"
                      fullWidth
                      variant="outlined"
                      autoComplete="on"
                    />

                    <TextField
                      sx={{
                        marginBottom: "16px",
                        marginRight: "10px",
                        borderRadius: 3,
                      }}
                      label="Company ID"
                      value={(customerId || "").toUpperCase()}
                      onChange={handleCompanyNameChange}
                      variant="outlined"
                      fullWidth
                    />
                  </div>

                  <div>
                    <FormControl
                      sx={{
                        width: "100%",
                        marginBottom: "10px",
                        marginRight: "10px",
                        borderRadius: 3,
                      }}
                    >
                      <InputLabel>Customer Referance</InputLabel>
                      <Select
                        value={customerReferance || ""}
                        onChange={(e) => setCustomerreferance(e.target.value)}
                        label="Customer Referance"
                        fullWidth
                      >
                        <MenuItem value="Email">Email</MenuItem>
                        <MenuItem value="Phone">Phone</MenuItem>
                      </Select>
                    </FormControl>
                  </div>

                  <div>
                    <TextField
                      sx={{
                        // marginBottom: "16px",
                        marginRight: "10px",
                        borderRadius: 3,
                      }}
                      label="Project Name"
                      value={projectName}
                      onChange={(e) => setProjectName(e.target.value)}
                      variant="outlined"
                      fullWidth
                    />
                  </div>

                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "flex-end",
                      marginBottom: "16px",
                    }}
                  >
                    <LocalizationProvider dateAdapter={AdapterDayjs}>
                      <DatePicker
                        sx={{
                          width: "50%",
                          mb: "16px",
                          mr: "10px",
                          mt: "20px",
                          borderRadius: 3,
                        }}
                        label="Quote Given Date"
                        variant="outlined"
                        value={selectedDate ? dayjs(selectedDate) : null}
                        onChange={handleQuoteGivenDateChange}
                        renderInput={(props) => <TextField {...props} />}
                        format="YYYY-MM-DD"
                      />
                    </LocalizationProvider>

                    {!editId && (
                      <FormControl
                        sx={{
                          "width": "50%",
                          "marginBottom": "16px",
                          "marginRight": "10px",
                          "borderRadius": 3,
                          "& .MuiOutlinedInput-root": {
                            // "borderRadius": 2,
                            "&:hover .MuiOutlinedInput-notchedOutline": {
                              borderColor: "#1976d2",
                            },
                            "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                              borderColor: "#1976d2",
                              borderWidth: "2px",
                            },
                          },
                          "& .MuiInputLabel-root.Mui-focused": {
                            color: "#1976d2",
                            fontWeight: 600,
                          },
                        }}
                      >
                        <InputLabel sx={{ fontWeight: 500 }}>
                          Quote Type
                        </InputLabel>
                        <Select
                          value={quoteCategory}
                          onChange={(e) => {
                            setQuoteCategory(e.target.value);
                            if (e.target.value === "Environmental Testing") {
                              setCatCode("TS1");
                            } else if (e.target.value === "EMI & EMC") {
                              setCatCode("TS2");
                            } else if (e.target.value === "Reliability") {
                              setCatCode("RE");
                            } else if (e.target.value === "Item Soft") {
                              setCatCode("IT");
                            } else if (e.target.value === "Software") {
                              setCatCode("SOFTWARE");
                            } else if (e.target.value === "Others") {
                              setCatCode("Others");
                            }
                          }}
                          label="Quote Type"
                        >
                          <MenuItem
                            value="Environmental Testing"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            🌡️ Environmental Testing
                          </MenuItem>
                          <MenuItem
                            value="Reliability"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            🔧 Reliability
                          </MenuItem>
                          <MenuItem
                            value="EMI & EMC"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            ⚡ EMI & EMC
                          </MenuItem>
                          <MenuItem
                            value="Item Soft"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            📦 Item Soft
                          </MenuItem>
                          <MenuItem
                            value="Software"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            💻 Software
                          </MenuItem>
                          <MenuItem
                            value="Others"
                            sx={{
                              "&:hover": { backgroundColor: "#e3f2fd" },
                              "&.Mui-selected": {
                                "backgroundColor": "#1976d2",
                                "color": "white",
                                "&:hover": { backgroundColor: "#1565c0" },
                              },
                            }}
                          >
                            📋 Others
                          </MenuItem>
                        </Select>
                      </FormControl>
                    )}

                    <TextField
                      sx={{
                        width: "50%",
                        marginBottom: "16px",
                        marginRight: "10px",
                        borderRadius: 3,
                      }}
                      label="Quotation Version"
                      variant="outlined"
                      value={quoteVersion}
                      onChange={(e) => {
                        setQuoteVersion(e.target.value);
                      }}
                      fullWidth
                    />
                  </Box>
                </Box>
              </Container>
            </Grid>
          </Grid>
        </Card>

        <Grid item xs={12} textAlign="center">
          <Typography
            sx={{ marginTop: "10px", marginBottom: "10px" }}
            variant="h5"
          >
            Test Details
          </Typography>
        </Grid>

        <Card sx={{ width: "100%", padding: "20px" }}>
          <Grid
            container
            justifyContent="center"
            sx={{ marginTop: "10", paddingBottom: "3" }}
          >
            <Grid item xs={12}>
              <TableContainer sx={tableContainerStyle}>
                <Table sx={{ minWidth: "100%" }} aria-label="simple table">
                  <TableHead sx={tableHeaderStyle}>
                    <TableRow>
                      <TableCell sx={tableSerialNumberCellStyle}>
                        {" "}
                        Sl No
                      </TableCell>
                      {(quoteCategory === "Environmental Testing" ||
                        quoteCategory === "EMI & EMC" ||
                        quoteCategory === "Reliability" ||
                        quoteCategory === "Software" ||
                        quoteCategory === "Others") && (
                        <TableCell align="center" sx={tableCellStyle}>
                          Test Description
                        </TableCell>
                      )}

                      {(quoteCategory === "Environmental Testing" ||
                        quoteCategory === "EMI & EMC") && (
                        <>
                          <TableCell align="center" sx={tableCellStyle}>
                            SAC No
                          </TableCell>
                          <TableCell align="center" sx={tableCellStyle}>
                            {" "}
                            Duration/Quantity
                          </TableCell>
                          <TableCell align="center" sx={tableCellStyle}>
                            Unit
                          </TableCell>
                          <TableCell align="center" sx={tableCellStyle}>
                            Per Unit Charge
                          </TableCell>
                        </>
                      )}

                      {quoteCategory === "Item Soft" && (
                        <TableCell align="center" sx={tableCellStyle}>
                          Module
                        </TableCell>
                      )}
                      <TableCell align="center" sx={tableCellStyle}>
                        Amount
                      </TableCell>

                      <TableCell align="center">
                        <IconButton
                          size="small"
                          onClick={addRow}
                          sx={{ color: "white" }}
                        >
                          <Tooltip title="Add Row" arrow>
                            <AddIcon />
                          </Tooltip>
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  </TableHead>

                  <TableBody>
                    {tableData.map((row) => (
                      <StyledTableRow
                        key={row.id}
                        sx={{
                          "&:last-child td, &:last-child th": { border: 0 },
                        }}
                      >
                        <TableCell component="th" scope="row">
                          {row.slno}
                        </TableCell>
                        {(quoteCategory === "Environmental Testing" ||
                          quoteCategory === "EMI & EMC" ||
                          quoteCategory === "Reliability" ||
                          quoteCategory === "Software" ||
                          quoteCategory === "Others") && (
                          <TableCell align="center">
                            <TextField
                              value={row.testDescription}
                              onChange={(e) =>
                                handleInputChange(
                                  row.slno,
                                  "testDescription",
                                  e.target.value,
                                )
                              }
                            />
                          </TableCell>
                        )}
                        {(quoteCategory === "Environmental Testing" ||
                          quoteCategory === "EMI & EMC") && (
                          <>
                            <TableCell align="center">
                              <TextField
                                value={row.sacNo}
                                onChange={(e) =>
                                  handleInputChange(
                                    row.slno,
                                    "sacNo",
                                    e.target.value,
                                  )
                                }
                              />
                            </TableCell>

                            <TableCell align="center">
                              <TextField
                                value={row.duration}
                                type="number"
                                onChange={(e) =>
                                  handleCellChange(
                                    row.slno,
                                    "duration",
                                    e.target.value,
                                  )
                                }
                              />
                            </TableCell>

                            <TableCell align="center">
                              <FormControl sx={{ minWidth: "150px" }}>
                                <Select
                                  value={row.unit}
                                  onChange={(e) =>
                                    handleInputChange(
                                      row.slno,
                                      "unit",
                                      e.target.value,
                                    )
                                  }
                                >
                                  <MenuItem value="Hour"> Hour </MenuItem>
                                  <MenuItem value="Test"> Test </MenuItem>
                                  <MenuItem value="Per Sample">
                                    {" "}
                                    Per Sample{" "}
                                  </MenuItem>
                                  <MenuItem value="Days"> Days </MenuItem>
                                </Select>
                              </FormControl>
                            </TableCell>

                            <TableCell align="center">
                              <TextField
                                value={row.perUnitCharge}
                                type="number"
                                onChange={(e) =>
                                  handleCellChange(
                                    row.slno,
                                    "perUnitCharge",
                                    e.target.value,
                                  )
                                }
                              />
                            </TableCell>
                          </>
                        )}
                        {quoteCategory === "Item Soft" && (
                          <>
                            <TableCell align="center">
                              <FormControl sx={{ minWidth: "150px" }}>
                                <Select
                                  value={row.module_id}
                                  onChange={(e) =>
                                    handleInputChange(
                                      row.slno,
                                      "module_id",
                                      e.target.value,
                                    )
                                  }
                                >
                                  {modules.map((item) => (
                                    <MenuItem key={item.id} value={item.id}>
                                      {item.module_name} -{" "}
                                      {item.module_description}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            </TableCell>
                          </>
                        )}

                        <TableCell align="center">
                          <TextField
                            value={row.amount}
                            type="number"
                            onChange={(e) =>
                              handleCellChange(
                                row.slno,
                                "amount",
                                e.target.value,
                              )
                            }
                          />
                        </TableCell>

                        <TableCell align="center">
                          <IconButton
                            color="secondary"
                            size="small"
                            onClick={() => removeRow(row.id)}
                          >
                            <Tooltip title="Remove row" arrow>
                              <RemoveIcon />
                            </Tooltip>
                          </IconButton>
                        </TableCell>
                      </StyledTableRow>
                    ))}
                  </TableBody>
                </Table>
                  <Box display="flex" justifyContent="flex-end">
                    <Button
                      variant="outlined"
                      onClick={addRow}
                      sx={{
                        mt: 1,
                        ml: 1,
                        minWidth: "120px",
                        textAlign: "center",
                      }}
                    >
                      Add Row
                    </Button>
                  </Box>

                <Divider sx={{ my: 2 }} />

                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                  }}
                >
                  <Typography variant="h6" sx={{ p: 1 }}>
                    Taxable Amount (₹): {taxableAmount.toFixed(2)}
                  </Typography>
                  <Typography variant="h6" sx={{ p: 1, textAlign: "center" }}>
                    Total Taxable Amount in Rupees: {totalAmountWords}
                  </Typography>
                </Box>
              </TableContainer>
            </Grid>
          </Grid>
        </Card>

        <Box sx={{ marginTop: 3, marginBottom: 0.5, alignContent: "center" }}>
          <Button
            sx={{
              borderRadius: 3,
              mx: 0.5,
              mb: 1,
              bgcolor: "orange",
              color: "white",
              borderColor: "black",
            }}
            variant="contained"
            color="primary"
            onClick={() => navigate("/quotation_dashboard")}
          >
            Close
          </Button>

          <Button
            startIcon={
              isSubmitting ? (
                <CircularProgress size={20} color="inherit" />
              ) : editId ? (
                <FileDownloadIcon />
              ) : (
                <AddIcon />
              )
            }
            sx={{
              "borderRadius": 2,
              "mx": 0.5,
              "mb": 1,
              "background": isSubmitting
                ? "#cccccc"
                : "linear-gradient(45deg, #ff6b35 30%, #f7931e 90%)",
              "color": "white",
              "px": 4,
              "py": 1.5,
              "fontSize": "1rem",
              "fontWeight": 600,
              "boxShadow": isSubmitting
                ? "none"
                : "0 4px 15px rgba(255, 107, 53, 0.3)",
              "&:hover": {
                background: isSubmitting
                  ? "#cccccc"
                  : "linear-gradient(45deg, #e55a2b 30%, #e08112 90%)",
                boxShadow: isSubmitting
                  ? "none"
                  : "0 6px 20px rgba(255, 107, 53, 0.4)",
              },
              "&:disabled": {
                background: "#cccccc",
                color: "#666666",
              },
            }}
            variant="contained"
            type="submit"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? editId
                ? "Updating..."
                : "Creating..."
              : editId
                ? "Update Quotation"
                : "Create Quotation"}
          </Button>

          {editId && (
            <Tooltip title="Download quotation" arrow>
              <Button
                variant="contained"
                startIcon={<FileDownloadIcon />}
                sx={{
                  borderRadius: 3,
                  mx: 0.5,
                  mb: 1,
                  bgcolor: "orange",
                  color: "white",
                  borderColor: "black",
                }}
                onClick={handleDownloadQuote}
              >
                Download
              </Button>
            </Tooltip>
          )}

          {/* Dialog for PDF generation */}
          {showPdfDialog && (
            <DocToPdf id={pdfId || editId} onClose={() => setShowPdfDialog(false)} />
          )}

          {/* Saved from an enquiry: the next steps without going back to the enquiry */}
          <Dialog open={!!enquiryNext} onClose={() => !markingSent && leaveEnquiryNext()} maxWidth="xs" fullWidth>
            <DialogTitle>Quotation {enquiryNext?.quotationId} saved</DialogTitle>
            <DialogContent dividers>
              <Typography variant="body2" gutterBottom>
                It is linked to enquiry {rfqRef || rfqReference(rfqId)}.
              </Typography>
              <Typography variant="body2" fontWeight={600} mt={1}>
                1. Download the document
              </Typography>
              <Button
                size="small"
                variant="outlined"
                startIcon={<FileDownloadIcon />}
                disabled={!enquiryNext?.dbId}
                onClick={() => {
                  setPdfId(enquiryNext.dbId);
                  setShowPdfDialog(true);
                }}
                sx={{ mt: 0.5 }}
              >
                Download
              </Button>
              <Typography variant="body2" fontWeight={600} mt={2}>
                2. Send it to the customer from Outlook, then mark it sent
              </Typography>
              <TextField
                size="small"
                type="date"
                label="First follow-up on"
                InputLabelProps={{ shrink: true }}
                value={enquiryNext?.followup || ""}
                onChange={(e) => setEnquiryNext({ ...enquiryNext, followup: e.target.value })}
                sx={{ mt: 1 }}
              />
            </DialogContent>
            <DialogActions>
              <Button color="inherit" onClick={leaveEnquiryNext} disabled={markingSent}>
                Later
              </Button>
              <Button variant="contained" color="success" onClick={markQuoteSent} disabled={markingSent}>
                {markingSent ? "Saving…" : "Mark as Quote sent"}
              </Button>
            </DialogActions>
          </Dialog>
        </Box>
      </form>
    </div>
  );
}
