import { useContext, useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  TextField,
  Typography,
} from "@mui/material";
import { toast } from "react-toastify";
import CloseIcon from "@mui/icons-material/Close";
import EditIcon from "@mui/icons-material/Edit";
import DownloadIcon from "@mui/icons-material/Download";
import RequestQuoteIcon from "@mui/icons-material/RequestQuote";
import BusinessIcon from "@mui/icons-material/Business";
import DescriptionIcon from "@mui/icons-material/Description";
import ListAltIcon from "@mui/icons-material/ListAlt";
import EventIcon from "@mui/icons-material/Event";
import PersonIcon from "@mui/icons-material/Person";
import CurrencyRupeeIcon from "@mui/icons-material/CurrencyRupee";
import HistoryIcon from "@mui/icons-material/History";
import DeleteIcon from "@mui/icons-material/Delete";
import dayjs from "dayjs";

import { serverBaseAddress } from "../Pages/APIPage";
import DocToPdf from "./DocToPdf";
import { UserContext } from "../Pages/UserContext";
import AuditHistoryDialog from "../components/AuditHistoryDialog";
import {
  BRAND,
  DetailCard,
  PreviewDialog,
  SectionTable,
  outlinedButtonSx,
  primaryButtonSx,
  textButtonSx,
} from "../components/PreviewLayout";

const CATEGORY_COLOR = {
  "Environmental Testing": "info",
  "EMI & EMC": "secondary",
  "Reliability": "success",
  "Item Soft": "warning",
  "Software": "primary",
  "Others": "default",
};
const rupees = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? `₹ ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";
};
const parseLines = (tests) => {
  try {
    const lines = typeof tests === "string" ? JSON.parse(tests || "[]") : tests;
    return Array.isArray(lines) ? lines : [];
  } catch (e) {
    return [];
  }
};

/**
 * A quotation in the job card preview's look: customer, quotation details, the test lines and
 * the total, with Edit (the quotation page), Download (the Word document), the change log, and
 * Delete for Administration (the server checks it too). onDeleted: called after a delete.
 */
export default function QuotationPreview({ id, open, onClose, onDeleted }) {
  const navigate = useNavigate();
  const { access } = useContext(UserContext);
  const isAdmin = !!access?.isAdmin;
  const [logOpen, setLogOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const deleteQuotation = async () => {
    setDeleting(true);
    try {
      await axios.delete(`${serverBaseAddress}/api/quotation/${id}`);
      toast.success(`Quotation ${quote.quotation_ids} deleted`);
      setDeleteOpen(false);
      onDeleted?.(id);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.error || "The quotation could not be deleted");
    } finally {
      setDeleting(false);
    }
  };
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");
  const [modules, setModules] = useState({});
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open || !id) return;
    setQuote(null);
    setError("");
    axios
      .get(`${serverBaseAddress}/api/quotation/${id}`)
      .then(({ data }) => (data?.[0] ? setQuote(data[0]) : setError("This quotation was not found. It may have been deleted.")))
      .catch(() => setError("The quotation could not be loaded. Try again."));
  }, [open, id]);

  // Item Soft lines hold a module id: show its name
  useEffect(() => {
    if (quote?.quote_category !== "Item Soft") return;
    axios
      .get(`${serverBaseAddress}/api/getItemsoftModules/`)
      .then(({ data }) => setModules(Object.fromEntries((data || []).map((m) => [m.id, `${m.module_name} - ${m.module_description}`]))))
      .catch(() => {});
  }, [quote?.quote_category]);

  const category = quote?.quote_category || "";
  const lines = parseLines(quote?.tests);
  const isTesting = category === "Environmental Testing" || category === "EMI & EMC";
  const isItemSoft = category === "Item Soft";
  const headers = isTesting
    ? ["Sl No", "Test Description", "SAC No", "Duration / Quantity", "Unit", "Per Unit Charge", "Amount"]
    : isItemSoft
      ? ["Sl No", "Module", "Amount"]
      : ["Sl No", "Description", "Amount"];
  const rows = lines.map((l, i) =>
    isTesting
      ? [i + 1, l.testDescription, l.sacNo, l.duration, l.unit, rupees(l.perUnitCharge), rupees(l.amount)]
      : isItemSoft
        ? [i + 1, modules[l.module_id] || l.module_id, rupees(l.amount)]
        : [i + 1, l.testDescription, rupees(l.amount)],
  );
  const date = quote?.quote_given_date && dayjs(quote.quote_given_date).isValid() ? dayjs(quote.quote_given_date) : null;

  const chips = quote
    ? [
        category && { label: category, color: CATEGORY_COLOR[category] || "default" },
        date && { label: `Given ${date.format("DD MMM YYYY")}`, icon: <EventIcon /> },
        quote.quote_created_by && { label: `By ${quote.quote_created_by}`, icon: <PersonIcon /> },
        quote.quote_version && { label: `Version ${quote.quote_version}`, icon: <DescriptionIcon /> },
        rupees(quote.total_amount) && { label: rupees(quote.total_amount), icon: <CurrencyRupeeIcon /> },
      ].filter(Boolean)
    : [];

  const actions = (
    <>
      <Button sx={primaryButtonSx} variant="contained" startIcon={<EditIcon />} disabled={!quote} onClick={() => navigate(`/quotation/${id}`)}>
        Edit/Update
      </Button>
      <Button sx={outlinedButtonSx} variant="outlined" startIcon={<DownloadIcon />} disabled={!quote} onClick={() => setDownloading(true)}>
        Download
      </Button>
      <Button sx={outlinedButtonSx} variant="outlined" startIcon={<HistoryIcon />} disabled={!quote} onClick={() => setLogOpen(true)}>
        View Change Log
      </Button>
      {isAdmin && (
        <Button
          sx={{ borderRadius: 3, mx: 0.5, mb: 1 }}
          variant="outlined"
          color="error"
          startIcon={<DeleteIcon />}
          disabled={!quote}
          onClick={() => {
            setConfirmText("");
            setDeleteOpen(true);
          }}
        >
          Delete
        </Button>
      )}
      <Button sx={textButtonSx} variant="text" startIcon={<CloseIcon />} onClick={onClose}>
        Close
      </Button>
    </>
  );

  return (
    <>
      <PreviewDialog
        open={open}
        onClose={onClose}
        overline="Quotation"
        title={quote?.quotation_ids || "…"}
        subtitle={quote?.company_name}
        headerIcon={<RequestQuoteIcon />}
        chips={chips}
        actions={actions}
      >
        {error && <Alert severity="error">{error}</Alert>}
        {!quote && !error && (
          <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
            <CircularProgress />
          </Box>
        )}
        {quote && (
          <>
            <Grid container spacing={2}>
              <DetailCard
                title="Customer"
                icon={<BusinessIcon fontSize="small" />}
                items={[
                  { label: "Company Name", value: quote.company_name },
                  { label: "Company ID", value: quote.customer_id },
                  { label: "Address", value: quote.company_address },
                ]}
              />
              <DetailCard
                title="Contact"
                icon={<PersonIcon fontSize="small" />}
                items={[
                  { label: "Contact Person", value: quote.kind_attention },
                  { label: "Email", value: quote.customer_email },
                  { label: "Contact Number", value: quote.customer_contact_number },
                  { label: "Customer Reference", value: quote.customer_referance },
                ]}
              />
              <DetailCard
                title="Quotation"
                icon={<DescriptionIcon fontSize="small" />}
                items={[
                  { label: "Quotation ID", value: quote.quotation_ids },
                  { label: "Quote Given Date", value: date ? date.format("DD/MM/YYYY") : "" },
                  { label: "Quote Type", value: category },
                  { label: "Version", value: quote.quote_version },
                  { label: "Project Name", value: quote.project_name },
                  { label: "Quote Given By", value: quote.quote_created_by },
                ]}
              />
            </Grid>

            <SectionTable
              title={isTesting ? "Test Details" : isItemSoft ? "Modules" : "Line Items"}
              icon={<ListAltIcon fontSize="small" />}
              headers={headers}
              rows={rows}
              footer={
                <Box sx={{ mt: 2, textAlign: "right" }}>
                  <Typography sx={{ fontWeight: 700, color: BRAND }}>Taxable Amount: {rupees(quote.total_amount) || "–"}</Typography>
                  {quote.total_taxable_amount_in_words && (
                    <Typography variant="body2" color="text.secondary">
                      {quote.total_taxable_amount_in_words}
                    </Typography>
                  )}
                </Box>
              }
            />
            {rows.length === 0 && (
              <Alert severity="info" sx={{ mt: 2 }}>
                This quotation has no lines.
              </Alert>
            )}
          </>
        )}
      </PreviewDialog>

      {downloading && <DocToPdf id={id} onClose={() => setDownloading(false)} />}

      <AuditHistoryDialog
        open={logOpen}
        onClose={() => setLogOpen(false)}
        endpoint={`/api/quotation/${id}/changelog`}
        title={`Quotation ${quote?.quotation_ids || ""} Change History`}
        emptyText="No changes recorded for this quotation yet. Changes are recorded from now on."
      />

      {/* Delete (Administration): type the quotation ID to confirm */}
      <Dialog open={deleteOpen} onClose={() => !deleting && setDeleteOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Delete quotation {quote?.quotation_ids}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" gutterBottom>
            The quotation of {quote?.company_name || "this customer"} is removed from Lab Bee. A copy is kept for Administration and
            the deletion is shown in its change log.
          </Typography>
          <TextField
            fullWidth
            size="small"
            sx={{ mt: 1.5 }}
            label="Type the quotation ID to confirm"
            placeholder={quote?.quotation_ids}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            autoFocus
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteOpen(false)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            startIcon={deleting ? <CircularProgress size={16} color="inherit" /> : <DeleteIcon />}
            disabled={deleting || confirmText.trim() !== (quote?.quotation_ids || "").trim()}
            onClick={deleteQuotation}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
