# Local LLM on the Lab Bee server: install, load, run

This guide replaces `LOCAL_LLM_STEP1_SERVER.md` and adds what we learned since.  
Progress and pending work are in [LOCAL_AI_PROGRESS.md](LOCAL_AI_PROGRESS.md).

**Server:** srv560733, 62.72.59.80 (Hostinger KVM 2, Ubuntu 24.04); log in as `root`.  
**Never** install this on srv1002081 (89.116.21.64), which runs the other apps.

**What runs where:**

```
Browser ──https──> nginx (labbee.beanalytic.com) ──> Lab Bee backend (pm2, port 4002)
                                                        │  http://127.0.0.1:8081  (this server only)
                                                        v
                                             llama-server  (systemd service "llm-chat",
                                             user "llm", low priority, no internet access)
                                                        │
                                             /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf
```

- The model listens **only on 127.0.0.1:8081**. It is not reachable from the internet, and the service is blocked from making outgoing connections.
- **Data never leaves the server.** Questions and emails go from the Lab Bee backend to llama-server on the same machine.
- **No nginx change is needed.** The backend sets `X-Accel-Buffering: no` so the chat streams, and the nginx `proxy_read_timeout` is 300 s.

---

## 0. Server facts and what to expect

| Check | Value | Meaning |
|---|---|---|
| vCPU | 2 (AMD EPYC 7543P, AVX2, no AVX-512) | The main limit. The model shares these with Lab Bee. |
| RAM | 7.8 GB (about 6.3 GB free before the model) | Enough for a 1.7B–4B model |
| Disk | about 87 GB free | Plenty |
| OS | Ubuntu 24.04 | The official llama.cpp Ubuntu build works |

| Model | File | RAM | Measured speed | Use |
|---|---|---|---|---|
| **Qwen3-1.7B Q4_K_M** (in use) | 1.28 GB | about 2 GB at 4k context, about 2.5 GB at 16k with a q8 cache | **38 tokens/s reading, 17 tokens/s writing** | Chat, short tasks, comparison tests |
| Qwen3-4B Q4_K_M (optional) | 2.5 GB | about 3.5–4.5 GB | about half as fast (estimate) | Better answers, slower |

Both are Apache-2.0 licensed, so commercial use is allowed. One token is about ¾ of a word.

**Pinned versions** (check the checksums; if one says FAILED, stop):

| Item | Value |
|---|---|
| llama.cpp | release **b12359** (v1.0.0 stable, 13 Nov 2026), file `llama-b12359-bin-ubuntu-x64.tar.gz` |
| archive SHA-256 | `0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e` |
| Qwen3-1.7B-Q4_K_M.gguf (ggml-org) | SHA-256 `d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5` |
| Qwen3-4B-Q4_K_M.gguf (Qwen) | SHA-256 `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5` |

---

## 1. Add 4 GB swap (safety net, already done)

This stops an out-of-memory event from killing MySQL.

```bash
fallocate -l 4G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl vm.swappiness=10
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swappiness.conf
free -h        # Swap: 4.0Gi
```

## 2. Create the `llm` user and folders (already done)

The model runs as its own user, never as root.

```bash
useradd --system --home-dir /opt/llm --shell /usr/sbin/nologin llm
mkdir -p /opt/llm/models
```

## 3. Install llama.cpp (already done)

```bash
cd /opt/llm
wget https://github.com/ggml-org/llama.cpp/releases/download/b12359/llama-b12359-bin-ubuntu-x64.tar.gz
echo "0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e  llama-b12359-bin-ubuntu-x64.tar.gz" | sha256sum -c -
#   must print: OK

tar -xzf llama-b12359-bin-ubuntu-x64.tar.gz       # creates /opt/llm/llama-b12359/ (libraries sit next to the binary)
ln -sfn /opt/llm/llama-b12359 /opt/llm/current     # "current" = the version in use
/opt/llm/current/llama-server --version
```

If `--version` reports a missing library: `apt install -y libgomp1 libcurl4`, then try again.

## 4. Download the model (already done)

```bash
cd /opt/llm/models
wget -O Qwen3-1.7B-Q4_K_M.gguf \
  https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf
echo "d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5  Qwen3-1.7B-Q4_K_M.gguf" | sha256sum -c -
#   must print: OK

chown -R llm:llm /opt/llm
```

## 5. Run it by hand once (to learn and test)

Check that port 8081 is free (this should print nothing):

```bash
ss -ltnp | grep 8081
```

If the service is already running, stop it first with `systemctl stop llm-chat`. Then:

```bash
sudo -u llm nice -n 15 /opt/llm/current/llama-server \
  -m /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8081 \
  -c 4096 -t 2 --parallel 1 \
  --jinja --reasoning-budget 0
```

| Option | Meaning |
|---|---|
| `-m` | Model file to load |
| `--host 127.0.0.1` | Only this server can reach it. **Never use 0.0.0.0.** |
| `--port 8081` | Port |
| `-c 4096` | Context size in tokens (question + history + answer). Email reading needs 16384 (§9). |
| `-t 2` | 2 CPU threads |
| `--parallel 1` | One answer at a time; others wait |
| `--jinja` | Use the model's own chat format |
| `--reasoning-budget 0` | Turns off Qwen3's long "thinking" step, for faster answers |
| `--cache-type-k q8_0 --cache-type-v q8_0` | (§9) Store the context memory at 8-bit, which halves its RAM, so 16k fits under 3 GB |

Wait for `server is listening on http://127.0.0.1:8081`. Press Ctrl+C to stop. A model run by hand **stops when you close the SSH window**. That is why the Lab Bee page showed "Offline" before step 8 was done.

## 6. Test from the server

```bash
curl -s http://127.0.0.1:8081/health                 # {"status":"ok"}
curl -s http://127.0.0.1:8081/v1/models              # shows the model file
curl -s http://127.0.0.1:8081/props | grep -o '"n_ctx":[0-9]*'   # context size in use

curl -s http://127.0.0.1:8081/v1/chat/completions -H "Content-Type: application/json" -d '{
  "messages": [
    {"role":"system","content":"You are a helpful assistant for an environmental test lab. Answer briefly."},
    {"role":"user","content":"What is a damp heat test, in 3 sentences?"}],
  "max_tokens": 200 }' | python3 -m json.tool
```

In the `"timings"` block of the answer:
- `prompt_per_second` is reading speed (we measured 38);
- `predicted_per_second` is writing speed (we measured 17).

While it answers, `top` shows `llama-server` at about 200% CPU.

## 7. Reach it from your PC (dev testing)

The port is open only on the server, so use an **SSH tunnel from Windows PowerShell on your PC**. Don't run this inside an SSH session on the server: that creates a tunnel from the server to itself and gives a "REMOTE HOST IDENTIFICATION HAS CHANGED" warning.

```powershell
ssh -L 8081:127.0.0.1:8081 root@62.72.59.80
```

The server's ED25519 fingerprint is `SHA256:n1TxLYZtO/zmGXMo3LZXmAIsP7gMt3fbmvBPkm5CrQg`. Keep the window open, then:
- **http://localhost:8081** opens llama-server's own chat page.
- **Dev Lab Bee** (backend on your PC) reaches the model at the default `LOCAL_LLM_URL=http://127.0.0.1:8081`, so "Ask Lab Bee" shows Online.

The same in one command, which also starts the service and checks its health first:

```powershell
ssh -t -L 8081:127.0.0.1:8081 root@62.72.59.80 "systemctl start llm-chat; systemctl is-active llm-chat; curl -s http://127.0.0.1:8081/health; echo; echo 'Tunnel open - keep this window open (Ctrl+C to close)'; sleep infinity"
```

If you ever get a host-key warning on the PC because the server was rebuilt, check the fingerprint above, then run `ssh-keygen -R 62.72.59.80`.

## 8. Run it as a service: `llm-chat` (already done, with 4k context)

This is the unit that is installed now. It starts on boot, runs at low priority, has a memory cap and no internet:

```bash
test -x /opt/llm/current/llama-server && test -f /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf || { echo "MISSING FILES"; ls -la /opt/llm /opt/llm/models; }

cat > /etc/systemd/system/llm-chat.service <<'EOF'
[Unit]
Description=Lab Bee local LLM (llama-server)
After=network.target

[Service]
User=llm
Group=llm
ExecStart=/opt/llm/current/llama-server -m /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf --host 127.0.0.1 --port 8081 -c 4096 -t 2 --parallel 1 --jinja --reasoning-budget 0
Restart=on-failure
RestartSec=5

# Lab Bee (node, MySQL, nginx) always gets the CPU and disk first
Nice=15
CPUWeight=20
IOWeight=20
# Hard memory cap: if the model goes above it, only the model is stopped
MemoryMax=3G

# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadOnlyPaths=/opt/llm
# No internet: it may only talk to this machine
IPAddressDeny=any
IPAddressAllow=localhost

[Install]
WantedBy=multi-user.target
EOF

pkill -f llama-server; sleep 2          # stop a copy run by hand, if any
systemctl daemon-reload
systemctl enable --now llm-chat
sleep 10
systemctl is-active llm-chat            # active
curl -s http://127.0.0.1:8081/health; echo   # {"status":"ok"}
```

## 9. Pending: raise the context to 16k for email reading

The Claude vs local comparison sends whole emails. An average email is about 7,000 tokens, and the comparison page refuses to run at 4,096. Change the unit:

```bash
sed -i 's/ -c 4096 / -c 16384 --cache-type-k q8_0 --cache-type-v q8_0 /' /etc/systemd/system/llm-chat.service
grep ExecStart /etc/systemd/system/llm-chat.service    # check the new options are there
systemctl daemon-reload && systemctl restart llm-chat
sleep 15
systemctl is-active llm-chat
curl -s http://127.0.0.1:8081/props | grep -o '"n_ctx":[0-9]*'     # "n_ctx":16384
systemctl status llm-chat --no-pager | grep Memory                  # should stay under 3G
```

If it doesn't start, check `journalctl -u llm-chat -n 30 --no-pager`. Two fallbacks:
- If the log mentions the cache type or flash attention, remove `--cache-type-k q8_0 --cache-type-v q8_0` and raise `MemoryMax=3G` to `MemoryMax=4G`. A 16k context in full precision needs about 1.8 GB on top of the 1.3 GB model.
- To go back to how it was: change ` -c 16384 --cache-type-k q8_0 --cache-type-v q8_0 ` back to ` -c 4096 `, then daemon-reload and restart.

A bigger context doesn't make chat slower. It only lets longer text fit.

## 10. Daily commands

| What | Command |
|---|---|
| Is it running? | `systemctl is-active llm-chat` |
| Health | `curl -s http://127.0.0.1:8081/health` |
| Logs | `journalctl -u llm-chat -n 50 --no-pager` (live: `journalctl -u llm-chat -f`) |
| Start / stop / restart | `systemctl start llm-chat` / `systemctl stop llm-chat` / `systemctl restart llm-chat` |
| Don't start on boot | `systemctl disable llm-chat` (turn on again: `systemctl enable --now llm-chat`) |
| RAM and CPU in use | `systemctl status llm-chat --no-pager` ("Memory:", "CPU:"), or `top` |
| Server memory | `free -h` |
| Model and context in use | `curl -s http://127.0.0.1:8081/v1/models` and `curl -s http://127.0.0.1:8081/props \| grep -o '"n_ctx":[0-9]*'` |
| After editing the unit | `systemctl daemon-reload && systemctl restart llm-chat` |

If Lab Bee feels slow while the model answers, the low priority should already prevent this. If it still happens, stop the model with `systemctl stop llm-chat`. Lab Bee itself is not affected: the chat page then shows Offline, and the comparison page shows "Local model offline".

## 11. Switch or add a model

Example: Qwen3-4B, for better answers at about half the speed.

```bash
cd /opt/llm/models
wget -O Qwen3-4B-Q4_K_M.gguf https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf
echo "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5  Qwen3-4B-Q4_K_M.gguf" | sha256sum -c -
chown llm:llm Qwen3-4B-Q4_K_M.gguf

sed -i 's#Qwen3-1.7B-Q4_K_M.gguf#Qwen3-4B-Q4_K_M.gguf#; s/^MemoryMax=3G/MemoryMax=4500M/' /etc/systemd/system/llm-chat.service
systemctl daemon-reload && systemctl restart llm-chat
```

Lab Bee reads the model name from the server, so no code change is needed. To switch back, reverse the `sed` (file name and `MemoryMax=3G`), then daemon-reload and restart. Always download from the official account (Qwen or ggml-org) and check the SHA-256 shown on the model's Hugging Face file page.

**Upgrading llama.cpp:**
1. Download the new release into its own `/opt/llm/llama-bNNNNN` folder and check its checksum.
2. Run `ln -sfn /opt/llm/llama-bNNNNN /opt/llm/current`, then `chown -R llm:llm /opt/llm`, then `systemctl restart llm-chat`.
3. Keep the old folder until the new one is confirmed working. To roll back, point `current` back at it.

## 12. How Lab Bee uses it

| Feature | Backend | Notes |
|---|---|---|
| Ask Lab Bee (beta) chat, `/ask_lab_bee` | `Backend/assistant/AssistantAPI.js` | Streams the answer. Admin only for now. Max 6,000 characters per question, 1,000-token answers, one answer per user, 3 waiting. |
| Claude vs Local AI (temp), `/ai_compare` | `Backend/FeasibilityAutomation/intake/localIntakeAgent.js` via `AiAdminAPI.js` | Same prompt and JSON schema as the Claude intake. Text only. One run at a time, about 3–4 minutes per email. |

Both read `LOCAL_LLM_URL` (default `http://127.0.0.1:8081`). In production nothing needs to be set, because the backend and model are on the same server.

## 13. Remove everything (back to how the server was before)

Lab Bee, nginx, pm2 and MySQL are not touched.

```bash
systemctl disable --now llm-chat 2>/dev/null
rm -f /etc/systemd/system/llm-chat.service
systemctl daemon-reload
rm -rf /opt/llm
userdel llm

# optional: remove the swap (keeping it is harmless and protects MySQL)
swapoff /swapfile
sed -i '\#^/swapfile none swap sw 0 0$#d' /etc/fstab
rm -f /swapfile /etc/sysctl.d/99-swappiness.conf
sysctl vm.swappiness=60

curl -s http://127.0.0.1:8081/health || echo "model is gone"
```

The Lab Bee pages then show the model as offline. Nothing else breaks.

## 14. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Ask Lab Bee shows **Offline** | The service isn't running (`systemctl start llm-chat`), or on dev the tunnel window is closed (§7). Click the chip to check again. |
| `Unit llm-chat.service not found` | Step 8 wasn't done (the model was only run by hand). Run the §8 block. |
| Service won't start | `journalctl -u llm-chat -n 30 --no-pager`. Look for: an unknown option (remove it), a missing file (check `/opt/llm/current` and the model path), or out of memory (lower `-c`, or raise `MemoryMax`). |
| `address already in use` | Something is on 8081: `ss -ltnp \| grep 8081`. Often a copy run by hand: `pkill -f llama-server`. |
| Comparison says the context is too small | Do §9. |
| Comparison: "did not return valid JSON" or "cut off" | The small model struggles with long or complex emails. Record it as **Wrong** with a note; that is exactly what the comparison is for. |
| Host-key warning when tunnelling | You ran ssh on the server itself. Run it from PC PowerShell. If the server really changed, check the fingerprint, then `ssh-keygen -R 62.72.59.80`. |
| Server slow overall | `top`: is llama-server busy? Stop it with `systemctl stop llm-chat` while investigating. |
