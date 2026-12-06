import { Box, Typography } from "@mui/material";
import GraphMaker from "./GraphMaker";

/** TS1 > Graph Maker: a test graph PNG from a CSV / Excel data file */
export default function GraphMakerPage() {
  return (
    <Box sx={{ p: { xs: 1, md: 2 } }}>
      <Typography variant="h5" gutterBottom>
        Graph Maker
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Make a test graph from a data logger or chamber file and download it as a picture. In the report builder, the Graphs step has the same tool
        ("Make from data"), which adds the graph to the report directly.
      </Typography>
      <GraphMaker />
    </Box>
  );
}
