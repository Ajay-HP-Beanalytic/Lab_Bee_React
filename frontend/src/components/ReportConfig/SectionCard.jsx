import { Box, Card, CardContent, IconButton, Stack, Tooltip, Typography } from "@mui/material";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

/**
 * One section of the report builder, in its own card. With onToggle it can be made small
 * (collapsed): only its title row stays, with `summary` (e.g. "4 photos") beside it.
 */
export default function SectionCard({ title, subtitle, action, children, sx, collapsed = false, onToggle, summary }) {
  const small = !!onToggle && collapsed;
  return (
    <Card variant="outlined" sx={{ mb: 2, borderRadius: 2, ...sx }}>
      <CardContent sx={{ "&:last-child": { pb: small ? 1.5 : 2 }, ...(small ? { py: 1.5 } : {}) }}>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: !small && (subtitle || children) ? 1 : 0 }}>
          {onToggle && (
            <Tooltip title={collapsed ? "Show" : "Make small"}>
              <IconButton size="small" onClick={onToggle} sx={{ ml: -0.75 }}>
                {collapsed ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
          )}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {typeof title === "string" ? (
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                {title}
              </Typography>
            ) : (
              title
            )}
          </Box>
          {small && summary && (
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
              {summary}
            </Typography>
          )}
          {action}
        </Stack>
        {!small && subtitle && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 1.5 }}>
            {subtitle}
          </Typography>
        )}
        {!small && children}
      </CardContent>
    </Card>
  );
}
