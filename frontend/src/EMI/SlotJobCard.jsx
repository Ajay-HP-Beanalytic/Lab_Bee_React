// TS2 slot booking <-> job card.
//
// While booking, anyone may suggest the job card owner (JC Incharge) and supporting staff; the
// usual allocation rules apply when the job card is saved (the Lab Manager(EMI), the Lab Incharge
// or Administration assign; others may take a job card with no owner). From a booking, someone
// with TS2 job cards opens a new job card filled in from it, or adds the booking to an existing
// job card (several bookings may share one, e.g. pre-compliance then compliance). Once a booking
// has a job card, the owner is the job card's.
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Alert, Autocomplete, Box, Button, Chip, Divider, Grid, Stack, TextField, Typography } from "@mui/material";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import NoteAddIcon from "@mui/icons-material/NoteAdd";
import LinkIcon from "@mui/icons-material/Link";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";

const splitNames = (v) =>
  (Array.isArray(v) ? v : String(v || "").split(","))
    .map((n) => String(n || "").trim())
    .filter(Boolean);
export { splitNames as splitSlotNames };

/** People of TS2 Testing to suggest as owner / staff: [{ name, role }] */
export function useTs2People() {
  const [people, setPeople] = useState([]);
  useEffect(() => {
    let off = false;
    axios
      .get(`${serverBaseAddress}/api/jc-allocation/ts2/options`)
      .then((r) => !off && setPeople(r.data.people || []))
      .catch(() =>
        // no job card allocation access: the TS2 users list
        axios
          .get(`${serverBaseAddress}/api/getEMIUsers/`)
          .then((r) => !off && setPeople((r.data || []).map((u) => ({ name: u.name, role: u.role || "" }))))
          .catch(() => {}),
      );
    return () => {
      off = true;
    };
  }, []);
  return people;
}

/** Whether this user can make TS2 job cards, and the job cards a booking can join */
export function useSlotJcOptions(reloadKey) {
  const [options, setOptions] = useState({ canCreateJc: false, jobcards: [] });
  useEffect(() => {
    let off = false;
    axios
      .get(`${serverBaseAddress}/api/emi-slot/jc-options`)
      .then((r) => !off && setOptions({ canCreateJc: !!r.data.canCreateJc, jobcards: r.data.jobcards || [] }))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [reloadKey]);
  return options;
}

/**
 * Owner / supporting staff in the booking form (react-hook-form values jc_owner and
 * jc_support_staff). Read-only once the booking has a job card.
 */
export function SlotOwnerFields({ people, watch, setValue, linkedJc }) {
  const owner = watch("jc_owner") || "";
  const support = splitNames(watch("jc_support_staff"));
  const names = useMemo(() => [...new Set([...people.map((p) => p.name), owner, ...support].filter(Boolean))], [people, owner, support]);
  const roleOf = (n) => people.find((p) => p.name === n)?.role || "";

  return (
    <Box sx={{ mt: 2, p: 1.5, border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
      <Box display="flex" alignItems="center" gap={1} mb={1}>
        <AssignmentIndIcon sx={{ color: "#003366" }} fontSize="small" />
        <Typography variant="subtitle1" sx={{ color: "#003366", fontWeight: 600 }}>
          Job card owner (optional)
        </Typography>
      </Box>
      {linkedJc ? (
        <Alert severity="info" sx={{ py: 0 }}>
          This booking belongs to job card <b>{linkedJc.jcNumber}</b>. Its owner is set on the job card:{" "}
          <b>{linkedJc.owner || "not assigned yet"}</b>
          {linkedJc.support ? ` (supporting: ${splitNames(linkedJc.support).join(", ")})` : ""}.
        </Alert>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary" mb={1.5}>
            Who will own the job card for this booking. It is a suggestion: it becomes the owner when the job card is opened
            from this booking (the Lab Manager(EMI), the Lab Incharge or Administration assign the owner).
          </Typography>
          <Grid container spacing={2}>
            <Grid item xs={12} md={5}>
              <Autocomplete
                size="small"
                options={names}
                value={owner || null}
                onChange={(e, v) => {
                  setValue("jc_owner", v || "");
                  setValue("jc_support_staff", support.filter((n) => n !== v));
                }}
                renderOption={(props, n) => (
                  <li {...props} key={n}>
                    {n}
                    {roleOf(n) && (
                      <Typography component="span" variant="caption" color="text.secondary" ml={1}>
                        {roleOf(n)}
                      </Typography>
                    )}
                  </li>
                )}
                renderInput={(params) => <TextField {...params} label="Job card owner (JC Incharge)" placeholder="Choose" />}
              />
            </Grid>
            <Grid item xs={12} md={7}>
              <Autocomplete
                size="small"
                multiple
                filterSelectedOptions
                options={names.filter((n) => n !== owner)}
                value={support}
                onChange={(e, v) => setValue("jc_support_staff", v.slice(0, 10))}
                renderInput={(params) => <TextField {...params} label="Supporting staff" placeholder="Add people" />}
              />
            </Grid>
          </Grid>
        </>
      )}
    </Box>
  );
}

/**
 * The job card part of a booking's details: open its job card, or make one from the booking /
 * add the booking to an existing job card.
 */
export function SlotJobCardBox({ booking, jcOptions, onCreate, onOpen, onChanged }) {
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!booking) return null;
  const { canCreateJc, jobcards } = jcOptions;
  const linked = booking.jc_number;

  const link = async (jcNumber) => {
    setBusy(true);
    try {
      await axios.put(`${serverBaseAddress}/api/emi-slot/${encodeURIComponent(booking.id)}/jc`, { jcNumber });
      toast.success(jcNumber ? `Booking added to job card ${jcNumber}` : `Booking removed from job card ${linked}`);
      setAdding(false);
      setPick(null);
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not change the booking's job card");
    } finally {
      setBusy(false);
    }
  };

  // job cards of the same company first
  const company = String(booking.company_name || "").trim().toLowerCase();
  const sorted = [...jobcards].sort(
    (a, b) => (String(b.companyName || "").trim().toLowerCase() === company) - (String(a.companyName || "").trim().toLowerCase() === company),
  );

  return (
    <Box sx={{ px: 2, pb: 1 }}>
      <Divider sx={{ mb: 1.5 }} />
      <Typography variant="subtitle1" sx={{ color: "#003366", fontWeight: 600, mb: 1 }}>
        Job card
      </Typography>
      {linked ? (
        <>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap mb={1}>
            <Chip color="primary" label={linked} />
            {booking.jc_status && <Chip size="small" variant="outlined" label={booking.jc_status} />}
            <Typography variant="body2">
              Owner: <b>{booking.jc_incharge || "not assigned yet"}</b>
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {booking.jc_id && (
              <Button size="small" variant="contained" startIcon={<OpenInNewIcon />} onClick={() => onOpen?.(booking.jc_id)}>
                Open job card
              </Button>
            )}
            {canCreateJc && (
              <Button size="small" color="inherit" disabled={busy} onClick={() => link("")}>
                Remove from this job card
              </Button>
            )}
          </Stack>
        </>
      ) : (
        <>
          <Typography variant="body2" color="text.secondary" mb={1}>
            No job card yet.
            {booking.jc_owner ? (
              <>
                {" "}
                Suggested owner: <b>{booking.jc_owner}</b>
                {booking.jc_support_staff ? ` (supporting: ${splitNames(booking.jc_support_staff).join(", ")})` : ""}.
              </>
            ) : null}
          </Typography>
          {canCreateJc ? (
            <>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Button size="small" variant="contained" startIcon={<NoteAddIcon />} onClick={() => onCreate?.(booking.id)}>
                  Create job card
                </Button>
                <Button size="small" variant="outlined" startIcon={<LinkIcon />} onClick={() => setAdding((v) => !v)}>
                  Add to an existing job card
                </Button>
              </Stack>
              {adding && (
                <Stack direction="row" spacing={1} mt={1.5} alignItems="center">
                  <Autocomplete
                    size="small"
                    sx={{ flex: 1, minWidth: 260 }}
                    options={sorted}
                    value={pick}
                    onChange={(e, v) => setPick(v)}
                    getOptionLabel={(j) => `${j.jcNumber} - ${j.companyName || ""}`}
                    isOptionEqualToValue={(a, b) => a.jcNumber === b.jcNumber}
                    renderOption={(props, j) => (
                      <li {...props} key={j.jcNumber}>
                        <Box>
                          <b>{j.jcNumber}</b> {j.companyName}
                          <Typography variant="caption" color="text.secondary" display="block">
                            {[j.jcStatus, j.jcIncharge && `Owner: ${j.jcIncharge}`].filter(Boolean).join(" · ")}
                          </Typography>
                        </Box>
                      </li>
                    )}
                    renderInput={(params) => <TextField {...params} label="Job card" placeholder="Search number or company" />}
                  />
                  <Button variant="contained" disabled={!pick || busy} onClick={() => link(pick.jcNumber)}>
                    Add
                  </Button>
                </Stack>
              )}
            </>
          ) : (
            <Typography variant="caption" color="text.secondary">
              Someone with access to TS2 job cards can open the job card from this booking.
            </Typography>
          )}
        </>
      )}
    </Box>
  );
}
