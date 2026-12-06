import { Alert, Box, Button, Chip, IconButton, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import RestoreIcon from "@mui/icons-material/Restore";
import { dataTablesOf } from "../../Reports/TestGraphImages";
import SectionCard from "./SectionCard";

const UNIT_COLUMNS = [
  ["nomenclature", "Nomenclature", 2],
  ["qty", "Qty", 0.6],
  ["partNo", "Part number", 1.4],
  ["serialNo", "Serial number", 1.4],
];

const box = (props) => <TextField size="small" fullWidth variant="standard" InputProps={{ disableUnderline: false, sx: { fontSize: 14 } }} {...props} />;

/**
 * The test data tables printed before the graphs (TEST DESCRIPTION / UNITS UNDER TEST), as
 * tables to type into. Each starts with what the report prints from the job card; once changed
 * here it is kept with the report (content.dataTables) and printed as typed. "Reset" fills it
 * from the job card again.
 *
 * @param {object} props
 * @param {object} props.reportData - the report's job card data (prepareReportData)
 * @param {object} props.content - the builder's content
 * @param {(patch: object) => void} props.onContent
 */
export default function DataTablesEditor({ reportData, content, onContent }) {
  if (!reportData || !content) return null;
  // the units as edited in Table 02, as the report uses them
  const euts = content.euts || [];
  const data = euts.length ? { ...reportData, currentTestEutRows: euts } : reportData;
  const tables = dataTablesOf(data, content);
  if (!tables.length) return null;
  const own = content.dataTables || {};

  const setTable = (key, values) => onContent({ dataTables: { ...own, [key]: values } });
  const reset = (key) => {
    const { [key]: _gone, ...rest } = own;
    onContent({ dataTables: Object.keys(rest).length ? rest : undefined });
  };

  return (
    <SectionCard title="Test data tables (before the graphs)">
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Printed before the graphs. Filled from the job card; type over anything to change it for this report (watch the preview). A table changed here no
        longer follows later changes in the job card until you press Reset.
      </Typography>
      {tables.map(({ key, title, values: fromJobCard }) => {
        const edited = own[key];
        const v = edited || fromJobCard;
        const set = (patch) => setTable(key, { ...v, ...patch });
        const setUnit = (i, patch) => set({ units: v.units.map((u, k) => (k === i ? { ...u, ...patch } : u)) });
        const cellSx = { p: 0.5, borderColor: "#d0d7de" };
        const label = { ...cellSx, bgcolor: "#f6f8fa", fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", width: "20%" };
        return (
          <Paper key={key} variant="outlined" sx={{ p: 1.5, mb: 2 }}>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
              <Typography variant="subtitle2" sx={{ flex: 1 }}>
                {title}
              </Typography>
              {edited ? <Chip size="small" color="warning" variant="outlined" label="Changed here" /> : <Chip size="small" variant="outlined" label="From the job card" />}
              {edited && (
                <Tooltip title="Fill this table from the job card again">
                  <Button size="small" startIcon={<RestoreIcon />} onClick={() => reset(key)}>
                    Reset
                  </Button>
                </Tooltip>
              )}
            </Stack>

            <Box sx={{ bgcolor: "#FFC000", textAlign: "center", fontWeight: 700, fontSize: 13, py: 0.25, border: "1px solid #d0d7de" }}>TEST DESCRIPTION</Box>
            <Table size="small" sx={{ mb: 1.5, "& td": { border: "1px solid #d0d7de" } }}>
              <TableBody>
                <TableRow>
                  <TableCell sx={label}>TEST TYPE</TableCell>
                  <TableCell sx={cellSx} colSpan={3}>
                    {box({ value: v.testType, onChange: (e) => set({ testType: e.target.value }) })}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell sx={label}>TEST START DATE</TableCell>
                  <TableCell sx={cellSx}>{box({ value: v.startDate, placeholder: "DD-MM-YYYY", onChange: (e) => set({ startDate: e.target.value }) })}</TableCell>
                  <TableCell sx={label}>TEST END DATE</TableCell>
                  <TableCell sx={cellSx}>{box({ value: v.endDate, placeholder: "DD-MM-YYYY", onChange: (e) => set({ endDate: e.target.value }) })}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell sx={label}>TEST START TIME</TableCell>
                  <TableCell sx={cellSx}>{box({ value: v.startTime, placeholder: "hh:mm AM", onChange: (e) => set({ startTime: e.target.value }) })}</TableCell>
                  <TableCell sx={label}>TEST END TIME</TableCell>
                  <TableCell sx={cellSx}>{box({ value: v.endTime, placeholder: "hh:mm PM", onChange: (e) => set({ endTime: e.target.value }) })}</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell sx={label}>TEST SEVERITY</TableCell>
                  <TableCell sx={cellSx} colSpan={3}>
                    {box({ value: v.severity, multiline: true, onChange: (e) => set({ severity: e.target.value }) })}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            <Box sx={{ bgcolor: "#FFC000", textAlign: "center", fontWeight: 700, fontSize: 13, py: 0.25, border: "1px solid #d0d7de" }}>UNITS UNDER TEST</Box>
            <Table size="small" sx={{ "& td, & th": { border: "1px solid #d0d7de" } }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ ...label, width: 40 }}>S. No.</TableCell>
                  {UNIT_COLUMNS.map(([k, h]) => (
                    <TableCell key={k} sx={{ ...label, width: "auto" }}>
                      {h}
                    </TableCell>
                  ))}
                  <TableCell sx={{ ...label, width: 36 }} />
                </TableRow>
              </TableHead>
              <TableBody>
                {v.units.map((u, i) => (
                  <TableRow key={i}>
                    <TableCell sx={cellSx}>{i + 1}.</TableCell>
                    {UNIT_COLUMNS.map(([k]) => (
                      <TableCell key={k} sx={cellSx}>
                        {box({ value: u[k] || "", onChange: (e) => setUnit(i, { [k]: e.target.value }) })}
                      </TableCell>
                    ))}
                    <TableCell sx={cellSx}>
                      <IconButton size="small" onClick={() => set({ units: v.units.filter((_, k) => k !== i) })}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Button size="small" startIcon={<AddIcon />} sx={{ mt: 0.5 }} onClick={() => set({ units: [...v.units, { nomenclature: v.units[v.units.length - 1]?.nomenclature || "", qty: "", partNo: "", serialNo: "" }] })}>
              Add a unit
            </Button>
            {!v.units.length && (
              <Alert severity="info" sx={{ mt: 1, py: 0 }}>
                No units: the table prints only its headings.
              </Alert>
            )}
          </Paper>
        );
      })}
    </SectionCard>
  );
}
