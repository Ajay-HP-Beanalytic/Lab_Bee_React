import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { MenuItem, Stack, TextField } from "@mui/material";
import SearchBar from "../common/SearchBar";
import { serverBaseAddress } from "../Pages/APIPage";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");

/**
 * The period the dashboard shows, for the search: the date range when one is picked
 * ("YYYY-MM-DD - YYYY-MM-DD"), else the selected year and month (1-12). null when neither is set.
 * @returns {{from: string, to: string, label: string} | null}
 */
export function searchPeriod(year, month, dateRange) {
  const range = String(dateRange || "").match(/^(\d{4}-\d{2}-\d{2}) - (\d{4}-\d{2}-\d{2})$/);
  if (range) return { from: range[1], to: range[2], label: `${range[1]} to ${range[2]}` };
  const y = Number(year);
  const m = Number(month);
  if (!y || !m || m < 1 || m > 12) return null;
  const last = new Date(y, m, 0).getDate();
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(last)}`, label: `${MONTHS[m - 1]} ${y}` };
}

export const JC_SEARCH_FIELDS = [
  ["all", "All fields"],
  ["jc", "JC number"],
  ["company", "Company"],
  ["customer", "Customer"],
  ["project", "Project"],
  ["eut", "EUT (name / part / model / serial)"],
  ["test", "Test name / standard"],
  ["chamber", "Test chamber"],
  ["srf", "SRF / PO number"],
];

/**
 * Job card search for the TS1 / TS2 dashboards: a "Search in" choice and a box. It searches
 * the job cards opened in the period the dashboard shows (period: { from, to } as YYYY-MM-DD,
 * its month or date range) on the server and gives the rows to onResults; null when the search
 * is cleared (back to the month view). A new period searches again.
 */
export default function JobcardSearch({ lab, period, onResults, onSearching }) {
  const from = period?.from || "";
  const to = period?.to || "";
  const [field, setField] = useState("all");
  const [text, setText] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    const q = text.trim();
    const mine = ++seq.current;
    if (q.length < 2 || !from || !to) {
      onSearching?.(false);
      onResults(null);
      return undefined;
    }
    onSearching?.(true);
    const t = setTimeout(() => {
      axios
        .get(`${serverBaseAddress}/api/jobcards/search`, { params: { lab, field, q, from, to } })
        .then((r) => mine === seq.current && onResults(r.data.rows || [], { more: !!r.data.more, query: q, field }))
        .catch(() => mine === seq.current && onResults([], { error: true, query: q, field }))
        .finally(() => mine === seq.current && onSearching?.(false));
    }, 350);
    return () => clearTimeout(t);
    // onResults / onSearching are setters from the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lab, field, text, from, to]);

  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} sx={{ width: "100%" }}>
      <TextField select size="small" label="Search in" value={field} onChange={(e) => setField(e.target.value)} sx={{ minWidth: 170 }}>
        {JC_SEARCH_FIELDS.map(([k, t]) => (
          <MenuItem key={k} value={k}>
            {t}
          </MenuItem>
        ))}
      </TextField>
      <SearchBar
        placeholder="Search this period's job cards"
        searchInputText={text}
        onChangeOfSearchInput={(e) => setText(e.target.value)}
        onClearSearchInput={() => setText("")}
      />
    </Stack>
  );
}
