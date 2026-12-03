import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Autocomplete, Box, Button, Chip, Stack, TextField, Typography } from "@mui/material";
import SaveIcon from "@mui/icons-material/Save";
import { toast } from "react-toastify";
import { serverBaseAddress } from "../Pages/APIPage";

const nameKey = (v) => String(v || "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Saved companies (Quotation Essentials customer list) on the TS1 / TS2 job cards: picking
 * one fills the company name and address (still editable, only on this job card). A
 * company typed that is not in the list can be saved for next time.
 *   name, address: the job card's company name and address
 *   onPick({ name, address }): fill them in
 */
export default function CompanyPicker({ name, address, onPick, disabled }) {
  const [companies, setCompanies] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    () =>
      axios
        .get(`${serverBaseAddress}/api/jobcard-companies`)
        .then((r) => setCompanies(r.data.companies || []))
        .catch(() => setCompanies([])),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  const saved = useMemo(() => (companies || []).find((c) => nameKey(c.name) === nameKey(name)), [companies, name]);
  const typed = String(name || "").trim();

  const save = async () => {
    setSaving(true);
    try {
      await axios.post(`${serverBaseAddress}/api/jobcard-companies`, { name: typed, address });
      toast.success(`${typed} is saved. Pick it from the list next time.`);
      await load();
    } catch (e) {
      toast.error(e.response?.data?.message || "Could not save the company");
      load();
    } finally {
      setSaving(false);
    }
  };

  if (companies === null) return null;
  return (
    <Box sx={{ mb: 1 }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
        <Autocomplete
          sx={{ flex: 1, minWidth: 0 }}
          size="small"
          options={companies}
          value={null}
          disabled={disabled}
          blurOnSelect
          clearOnBlur
          getOptionLabel={(c) => c.name}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(e, c) => c && onPick({ name: c.name, address: c.address })}
          renderOption={(props, c) => (
            <li {...props} key={c.id}>
              <Box minWidth={0}>
                <Typography variant="body2" fontWeight={600}>
                  {c.name}
                </Typography>
                {c.address && (
                  <Typography variant="caption" color="text.secondary" display="block" noWrap>
                    {c.address}
                  </Typography>
                )}
              </Box>
            </li>
          )}
          noOptionsText="No saved company with this name. Type it below and save it."
          renderInput={(params) => <TextField {...params} label="Pick a saved company" placeholder="Start typing the company name" />}
        />
        {saved ? (
          <Chip size="small" color="success" variant="outlined" label="Saved company" />
        ) : typed ? (
          <Button size="small" variant="outlined" startIcon={<SaveIcon />} disabled={disabled || saving || !String(address || "").trim()} onClick={save}>
            Save as new company
          </Button>
        ) : null}
      </Stack>
      {!saved && typed && !String(address || "").trim() && (
        <Typography variant="caption" color="text.secondary">
          Enter the company address to save {typed} as a new company.
        </Typography>
      )}
    </Box>
  );
}
