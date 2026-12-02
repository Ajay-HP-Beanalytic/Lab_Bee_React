import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { MenuItem, Stack, TextField } from "@mui/material";
import SearchBar from "../common/SearchBar";
import { serverBaseAddress } from "../Pages/APIPage";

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
 * every job card (any month) on the server and gives the rows to onResults; null when the
 * search is cleared (back to the month view).
 */
export default function JobcardSearch({ lab, onResults, onSearching }) {
  const [field, setField] = useState("all");
  const [text, setText] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    const q = text.trim();
    const mine = ++seq.current;
    if (q.length < 2) {
      onSearching?.(false);
      onResults(null);
      return undefined;
    }
    onSearching?.(true);
    const t = setTimeout(() => {
      axios
        .get(`${serverBaseAddress}/api/jobcards/search`, { params: { lab, field, q } })
        .then((r) => mine === seq.current && onResults(r.data.rows || [], { more: !!r.data.more, query: q, field }))
        .catch(() => mine === seq.current && onResults([], { error: true, query: q, field }))
        .finally(() => mine === seq.current && onSearching?.(false));
    }, 350);
    return () => clearTimeout(t);
    // onResults / onSearching are setters from the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lab, field, text]);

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
        placeholder="Search all job cards"
        searchInputText={text}
        onChangeOfSearchInput={(e) => setText(e.target.value)}
        onClearSearchInput={() => setText("")}
      />
    </Stack>
  );
}
