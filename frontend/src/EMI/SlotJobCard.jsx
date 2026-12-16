// TS2 slot booking <-> job card.
//
// Job cards are made on the job card page; here a booking is only linked to one. In the booking's
// details someone with TS2 job cards chooses its job card number, changes it or clears it (several
// bookings may share one, e.g. pre-compliance then compliance). While booking, anyone may note who
// should own the job card; once a booking has a job card, the owner is the job card's.
import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Alert, Autocomplete, Box, Button, Chip, Divider, Grid, Stack, TextField, Typography, createFilterOptions } from "@mui/material";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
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

/** Whether this user works with TS2 job cards (may link bookings), and the job cards a booking can join */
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
            Who should own the job card for this booking. It is a suggestion, shown on the booking until a job card is linked (the
            Lab Manager(EMI), the Lab Incharge or Administration assign the owner on the job card).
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

// The list can be long: the first 100 matches are shown, typing narrows it
const filterJobcards = createFilterOptions({ limit: 100, stringify: (j) => `${j.jcNumber} ${j.companyName || ""}` });

/** The job card part of a booking's details: choose, change or clear its job card number, and open it */
export function SlotJobCardBox({ booking, jcOptions, onOpen, onChanged }) {
  const linked = booking?.jc_number || "";
  const [pick, setPick] = useState(linked); // the number chosen ("": none)
  const [busy, setBusy] = useState(false);
  useEffect(() => setPick(linked), [booking?.id, linked]);

  // job cards of the same company first; the linked one is always in the list
  const { canCreateJc: canLink, jobcards } = jcOptions;
  const options = useMemo(() => {
    const company = String(booking?.company_name || "").trim().toLowerCase();
    const same = (j) => !!company && String(j.companyName || "").trim().toLowerCase() === company;
    const list = [...jobcards].sort((a, b) => same(b) - same(a));
    if (linked && !list.some((j) => j.jcNumber === linked)) {
      list.unshift({ jcNumber: linked, companyName: "", jcStatus: booking.jc_status, jcIncharge: booking.jc_incharge });
    }
    return list;
  }, [jobcards, booking, linked]);
  if (!booking) return null;

  const save = async () => {
    setBusy(true);
    try {
      await axios.put(`${serverBaseAddress}/api/emi-slot/${encodeURIComponent(booking.id)}/jc`, { jcNumber: pick });
      toast.success(pick ? `Booking ${booking.id} linked to job card ${pick}` : `Booking ${booking.id} is no longer linked to job card ${linked}`);
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not change the booking's job card");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ px: 2, pb: 1 }}>
      <Divider sx={{ mb: 1.5 }} />
      <Typography variant="subtitle1" sx={{ color: "#003366", fontWeight: 600, mb: 1 }}>
        Job card
      </Typography>
      {linked ? (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap mb={1}>
          <Chip color="primary" label={linked} />
          {booking.jc_status && <Chip size="small" variant="outlined" label={booking.jc_status} />}
          <Typography variant="body2">
            Owner: <b>{booking.jc_incharge || "not assigned yet"}</b>
          </Typography>
          {booking.jc_id && (
            <Button size="small" startIcon={<OpenInNewIcon />} onClick={() => onOpen?.(booking.jc_id)}>
              Open job card
            </Button>
          )}
        </Stack>
      ) : (
        <Typography variant="body2" color="text.secondary" mb={1}>
          No job card linked yet.
          {booking.jc_owner ? (
            <>
              {" "}
              Suggested owner: <b>{booking.jc_owner}</b>
              {booking.jc_support_staff ? ` (supporting: ${splitNames(booking.jc_support_staff).join(", ")})` : ""}.
            </>
          ) : null}
        </Typography>
      )}
      {canLink ? (
        <Stack direction="row" spacing={1} mt={1.5} alignItems="center">
          <Autocomplete
            size="small"
            sx={{ flex: 1, minWidth: 220 }}
            options={options}
            filterOptions={filterJobcards}
            value={options.find((j) => j.jcNumber === pick) || null}
            onChange={(e, v) => setPick(v?.jcNumber || "")}
            getOptionLabel={(j) => [j.jcNumber, j.companyName].filter(Boolean).join(" - ")}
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
            renderInput={(params) => <TextField {...params} label="Job card number" placeholder="Search number or company" />}
          />
          <Button variant="contained" disabled={busy || pick === linked} onClick={save}>
            {linked && !pick ? "Unlink" : "Save"}
          </Button>
        </Stack>
      ) : (
        <Typography variant="caption" color="text.secondary">
          Someone with access to TS2 job cards can link the job card here.
        </Typography>
      )}
    </Box>
  );
}
