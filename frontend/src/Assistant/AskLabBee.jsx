// Ask Lab Bee (beta): a simple chat with the open-weight model running on our own
// server (Backend assistant/AssistantAPI.js). The chat lives in this page only:
// nothing is saved, and it is cleared on "New chat" or when the page is left.

import { Fragment, useEffect, useRef, useState } from "react";
import axios from "axios";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import PersonIcon from "@mui/icons-material/Person";
import SendIcon from "@mui/icons-material/Send";
import StopIcon from "@mui/icons-material/Stop";
import AddCommentIcon from "@mui/icons-material/AddComment";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import { serverBaseAddress } from "../Pages/APIPage";

const API = `${serverBaseAddress}/api/assistant`;
const MAX_CHARS = 6000; // same as the backend

const EXAMPLES = [
  "Explain IP65 in simple words.",
  "What is the difference between damp heat steady state and cyclic tests?",
  "Write a short, polite email asking a customer for the EUT dimensions and weight.",
  "Make this text clearer: ",
];

// ---- A small, safe Markdown view (no HTML is ever inserted) -------------------------

function inline(text) {
  // **bold**, `code`, *italic* / _italic_
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|\b_[^_]+_\b)/g);
  return parts.map((p, i) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(p))
      return (
        <Box key={i} component="code" sx={{ px: 0.5, borderRadius: 0.5, bgcolor: "action.hover", fontSize: "0.9em" }}>
          {p.slice(1, -1)}
        </Box>
      );
    if (/^(\*[^*]+\*|_[^_]+_)$/.test(p)) return <em key={i}>{p.slice(1, -1)}</em>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

function MarkdownText({ text }) {
  const blocks = [];
  const lines = String(text || "").split("\n");
  let list = null;
  let code = null;
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  lines.forEach((line) => {
    if (line.trim().startsWith("```")) {
      if (code) {
        blocks.push(code);
        code = null;
      } else {
        flushList();
        code = { type: "code", lines: [] };
      }
      return;
    }
    if (code) return code.lines.push(line);
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      if (!list || list.type !== type) {
        flushList();
        list = { type, items: [] };
      }
      list.items.push(bullet ? bullet[1] : numbered[2]);
      return;
    }
    flushList();
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (heading) blocks.push({ type: "h", text: heading[1] });
    else if (line.trim()) blocks.push({ type: "p", text: line });
  });
  flushList();
  if (code) blocks.push(code);

  return blocks.map((b, i) => {
    if (b.type === "h")
      return (
        <Typography key={i} variant="subtitle2" sx={{ mt: i ? 1.5 : 0, mb: 0.5 }}>
          {inline(b.text)}
        </Typography>
      );
    if (b.type === "code")
      return (
        <Box
          key={i}
          component="pre"
          sx={{ my: 1, p: 1.5, borderRadius: 1, bgcolor: "action.hover", overflowX: "auto", fontSize: 13, whiteSpace: "pre-wrap" }}
        >
          {b.lines.join("\n")}
        </Box>
      );
    if (b.type === "ul" || b.type === "ol")
      return (
        <Box key={i} component={b.type} sx={{ my: 0.5, pl: 3 }}>
          {b.items.map((it, j) => (
            <Typography key={j} component="li" variant="body2" sx={{ mb: 0.25 }}>
              {inline(it)}
            </Typography>
          ))}
        </Box>
      );
    return (
      <Typography key={i} variant="body2" sx={{ mb: 0.75 }}>
        {inline(b.text)}
      </Typography>
    );
  });
}

// ---- One message ------------------------------------------------------------------

function Message({ msg, waitingFor }) {
  const [copied, setCopied] = useState(false);
  const mine = msg.role === "user";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not allowed: nothing to do */
    }
  };
  return (
    <Stack direction={mine ? "row-reverse" : "row"} spacing={1.5} alignItems="flex-start" sx={{ mb: 2 }}>
      <Avatar sx={{ width: 32, height: 32, bgcolor: mine ? "grey.500" : "primary.main" }}>
        {mine ? <PersonIcon fontSize="small" /> : <SmartToyIcon fontSize="small" />}
      </Avatar>
      <Paper
        variant="outlined"
        sx={{
          px: 2,
          py: 1.25,
          maxWidth: { xs: "85%", md: "75%" },
          bgcolor: (t) => (mine ? alpha(t.palette.primary.main, 0.07) : t.palette.background.paper),
          borderColor: mine ? "primary.light" : "divider",
          position: "relative",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        {mine ? (
          <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>
            {msg.content}
          </Typography>
        ) : msg.content ? (
          <MarkdownText text={msg.content} />
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
            Reading your question… {waitingFor > 2 ? `${waitingFor}s` : ""}
          </Typography>
        )}
        {!mine && msg.content && msg.done && (
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 0.5 }}>
            {msg.seconds != null && (
              <Typography variant="caption" color="text.secondary">
                {msg.stopped ? "Stopped" : "Answered"} in {msg.seconds}s
              </Typography>
            )}
            <Tooltip title={copied ? "Copied" : "Copy answer"}>
              <IconButton size="small" onClick={copy} aria-label="Copy answer">
                {copied ? <CheckIcon fontSize="inherit" /> : <ContentCopyIcon fontSize="inherit" />}
              </IconButton>
            </Tooltip>
          </Stack>
        )}
      </Paper>
    </Stack>
  );
}

// ---- The page -------------------------------------------------------------------

export default function AskLabBee() {
  const [status, setStatus] = useState({ loading: true, online: false, model: "" });
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [waitingFor, setWaitingFor] = useState(0);
  const stopRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  const checkStatus = () =>
    axios
      .get(`${API}/status`)
      .then((r) => setStatus({ loading: false, ...r.data }))
      .catch(() => setStatus({ loading: false, online: false, model: "" }));

  useEffect(() => {
    checkStatus();
    return () => stopRef.current?.abort(); // leaving the page stops the answer
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  // Seconds waited for the first words (reading a long question takes a while on our CPU)
  useEffect(() => {
    if (!busy) return undefined;
    setWaitingFor(0);
    const t = setInterval(() => setWaitingFor((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const updateLast = (patch) =>
    setMessages((list) => {
      const copy = [...list];
      copy[copy.length - 1] = { ...copy[copy.length - 1], ...patch(copy[copy.length - 1]) };
      return copy;
    });

  async function send(textArg) {
    const text = String(textArg ?? input).trim();
    if (!text || busy) return;
    if (text.length > MAX_CHARS) {
      setError(`The message is too long (${text.length.toLocaleString()} characters, at most ${MAX_CHARS.toLocaleString()}).`);
      return;
    }
    setError("");
    setInput("");
    const history = [...messages.filter((m) => m.content), { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "", done: false }]);
    setBusy(true);
    const started = Date.now();
    const stop = new AbortController();
    stopRef.current = stop;
    let stopped = false;
    let gotWords = false;

    try {
      const res = await fetch(`${API}/chat`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })) }),
        signal: stop.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || body.message || `Ask Lab Bee answered with an error (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const piece = decoder.decode(value, { stream: true });
        if (piece) {
          gotWords = true;
          updateLast((m) => ({ content: m.content + piece }));
        }
      }
    } catch (err) {
      if (err.name === "AbortError") stopped = true;
      else {
        setError(err.message || "Ask Lab Bee could not answer");
        if (/offline/i.test(err.message || "")) setStatus((s) => ({ ...s, online: false }));
      }
    } finally {
      const seconds = Math.round((Date.now() - started) / 100) / 10;
      // An answer that never started is removed. After an error the question goes back
      // into the box so it can be sent again; after Stop it stays in the chat.
      if (!gotWords && !stopped) setInput(text);
      setMessages((list) => {
        const last = list[list.length - 1];
        if (last?.role !== "assistant" || last.done) return list; // "New chat" was pressed meanwhile
        if (!last.content) return stopped ? list.slice(0, -1) : list.slice(0, -2);
        return [...list.slice(0, -1), { ...last, done: true, stopped, seconds }];
      });
      stopRef.current = null;
      setBusy(false);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }

  const newChat = () => {
    stopRef.current?.abort();
    setMessages([]);
    setError("");
    setInput("");
    inputRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "calc(100vh - 110px)", minHeight: 420, maxWidth: 1000, mx: "auto", px: { xs: 1, sm: 2 } }}>
      {/* Header */}
      <Stack direction="row" alignItems="center" spacing={1.5} sx={{ py: 1.5, flexWrap: "wrap", rowGap: 1 }}>
        <SmartToyIcon color="primary" />
        <Box sx={{ flexGrow: 1, minWidth: 200 }}>
          <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
            Ask Lab Bee <Chip label="beta" size="small" sx={{ ml: 0.5, height: 20 }} />
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Runs on our own server. Nothing is sent outside and nothing is saved.
          </Typography>
        </Box>
        <Tooltip title={status.online ? "The model on our server is running" : "Click to check again"}>
          <Chip
            size="small"
            variant="outlined"
            color={status.loading ? "default" : status.online ? "success" : "error"}
            label={status.loading ? "Checking…" : status.online ? `Online${status.model ? ` · ${status.model}` : ""}` : "Offline"}
            onClick={checkStatus}
          />
        </Tooltip>
        <Button size="small" startIcon={<AddCommentIcon />} onClick={newChat} disabled={!messages.length && !input}>
          New chat
        </Button>
      </Stack>

      {/* Messages */}
      <Paper variant="outlined" sx={{ flexGrow: 1, overflowY: "auto", p: { xs: 1.5, sm: 2.5 }, bgcolor: "grey.50" }}>
        {!messages.length ? (
          <Box sx={{ textAlign: "center", mt: { xs: 2, sm: 6 }, px: 1 }}>
            <SmartToyIcon sx={{ fontSize: 48, color: "primary.main", opacity: 0.8 }} />
            <Typography variant="subtitle1" sx={{ mt: 1 }}>
              Ask a question, or paste text to summarise or improve
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2, maxWidth: 560, mx: "auto" }}>
              This first version does not see Lab Bee's records, emails or documents yet. It answers from general knowledge and
              from what you type here.
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" justifyContent="center">
              {EXAMPLES.map((q) => (
                <Chip
                  key={q}
                  label={q}
                  variant="outlined"
                  onClick={() => {
                    if (!q.endsWith(": ")) return send(q);
                    setInput(q);
                    inputRef.current?.focus();
                  }}
                  disabled={busy || (!status.online && !status.loading)}
                  sx={{ maxWidth: "100%", "& .MuiChip-label": { whiteSpace: "normal", py: 0.5 } }}
                />
              ))}
            </Stack>
          </Box>
        ) : (
          messages.map((m, i) => <Message key={i} msg={m} waitingFor={busy && i === messages.length - 1 ? waitingFor : 0} />)
        )}
        <div ref={endRef} />
      </Paper>

      {error && (
        <Alert severity="error" onClose={() => setError("")} sx={{ mt: 1 }}>
          {error}
        </Alert>
      )}
      {!status.loading && !status.online && !error && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          Ask Lab Bee is offline: the model on the server is not running. Administration can start it with{" "}
          <code>systemctl start llm-chat</code>.
        </Alert>
      )}

      {/* Input */}
      <Stack direction="row" spacing={1} alignItems="flex-end" sx={{ py: 1.5 }}>
        <TextField
          inputRef={inputRef}
          fullWidth
          multiline
          maxRows={8}
          size="small"
          placeholder="Ask Lab Bee…  (Enter to send, Shift+Enter for a new line)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          autoFocus
          helperText={input.length > MAX_CHARS * 0.8 ? `${input.length.toLocaleString()} / ${MAX_CHARS.toLocaleString()} characters` : " "}
          error={input.length > MAX_CHARS}
          FormHelperTextProps={{ sx: { textAlign: "right", m: 0 } }}
        />
        {busy ? (
          <Button variant="outlined" color="inherit" startIcon={<StopIcon />} onClick={() => stopRef.current?.abort()} sx={{ mb: 2.5, flexShrink: 0 }}>
            Stop
          </Button>
        ) : (
          <Button
            variant="contained"
            endIcon={<SendIcon />}
            onClick={() => send()}
            disabled={!input.trim() || input.length > MAX_CHARS}
            sx={{ mb: 2.5, flexShrink: 0 }}
          >
            Send
          </Button>
        )}
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ textAlign: "center", mt: -1.5, mb: 1 }}>
        Answers come from a small AI model and can be wrong. Check important facts, especially values from standards.
      </Typography>
    </Box>
  );
}
