# Local LLM: Step 1, a model running on our server

**Goal of this step:** run a small open-weight model on `srv560733` and chat with it in the browser.
There are no Lab Bee code changes in this step. Step 2 puts a simple chat page inside Lab Bee.

---

## What your server output means

| Check | Result                                   | Meaning                                                                                   |
| ----- | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| vCPUs | **2**                                    | This is the main limit. The model and Lab Bee share these 2 cores.                        |
| CPU   | AMD EPYC 7543P, **AVX2 yes**, AVX-512 no | Good. llama.cpp's AVX2 code path will be used.                                            |
| RAM   | 7.8 GB, **6.3 GB available**             | Enough for a **1.7B–4B** model. Too small for the 20B–30B models in the main plan.        |
| Swap  | **none**                                 | Risky: if memory runs out, Linux kills a process, possibly MySQL. We add 4 GB swap first. |
| Disk  | 87 GB free                               | Plenty.                                                                                   |
| OS    | Ubuntu 24.04                             | The official llama.cpp Ubuntu build works on it.                                          |

**What to expect:**

| Model                       | File size | RAM used | Speed on 2 vCPU (estimate) | Quality                         |
| --------------------------- | --------- | -------- | -------------------------- | ------------------------------- |
| **Qwen3 1.7B** (start here) | 1.3 GB    | ~2 GB    | ~8–12 words/s              | OK for simple Q&A and summaries |
| Qwen3 4B (try second)       | 2.5 GB    | ~3.5 GB  | ~3–6 words/s               | Noticeably better, but slower   |

Both are **Apache-2.0** licensed, so commercial use is allowed.
While the model is answering, it uses the CPU fully, so Lab Bee may feel slower for those seconds. Below we give the model a **lower priority** than Lab Bee, so Lab Bee always gets the CPU first.

**Versions pinned for this step:**

- **llama.cpp** `b12359` (the v1.0.0 stable release, 13 Nov 2026)
  - archive SHA-256: `0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e`
- **Qwen3-1.7B-Q4_K_M.gguf** from `ggml-org` (the llama.cpp team's own Hugging Face account)
  - SHA-256: `d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5`
- **Qwen3-4B-Q4_K_M.gguf** from `Qwen` (official)
  - SHA-256: `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`

---

## 1. Add 4 GB swap (safety net)

This is a safety net only. It stops an out-of-memory crash from killing MySQL.

```bash
fallocate -l 4G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
sysctl vm.swappiness=10
echo 'vm.swappiness=10' > /etc/sysctl.d/99-swappiness.conf
free -h        # Swap should now show 4.0Gi
```

## 2. Create a separate user and folders

The model runs as its own user, not as root.

```bash
useradd --system --home-dir /opt/llm --shell /usr/sbin/nologin llm
mkdir -p /opt/llm/models
cd /opt/llm
```

## 3. Install llama.cpp (pinned version, checksum checked)

```bash
cd /opt/llm
wget https://github.com/ggml-org/llama.cpp/releases/download/b12359/llama-b12359-bin-ubuntu-x64.tar.gz
echo "0bc1f091e8916102b6d8f2cf944233a620e90a0f856c72d0ce41150c65c2e72e  llama-b12359-bin-ubuntu-x64.tar.gz" | sha256sum -c -
#  must print: OK      (if it says FAILED, stop and tell me)

tar -xzf llama-b12359-bin-ubuntu-x64.tar.gz      # creates /opt/llm/llama-b12359/
ln -sfn /opt/llm/llama-b12359 /opt/llm/current    # "current" points to the version we use
/opt/llm/current/llama-server --version
```

If `--version` complains about a missing library (`libgomp`, `libcurl`), run `apt install -y libgomp1 libcurl4` and try again.

## 4. Download the model (checksum checked)

```bash
cd /opt/llm/models
wget -O Qwen3-1.7B-Q4_K_M.gguf \
  https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf
echo "d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5  Qwen3-1.7B-Q4_K_M.gguf" | sha256sum -c -
#  must print: OK

chown -R llm:llm /opt/llm
```

## 5. First run by hand (to learn what each option does)

First check that nothing else uses port 8081 (this should print nothing):

```bash
ss -ltnp | grep 8081
```

If it prints something, stop and tell me, and we pick another port.

`nice -n 15` gives the model a low priority, so Lab Bee gets the CPU first even during this test:

```bash
sudo -u llm nice -n 15 /opt/llm/current/llama-server \
  -m /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf \
  --host 127.0.0.1 --port 8081 \
  -c 4096 -t 2 --parallel 1 \
  --jinja --reasoning-budget 0
```

| Option                 | Meaning                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `-m`                   | Which model file to load.                                                                                      |
| `--host 127.0.0.1`     | **Only this server can reach it.** It is not open to the internet. Never change this to `0.0.0.0`.             |
| `--port 8081`          | The port it listens on.                                                                                        |
| `-c 4096`              | Context size: how much text (question + history + answer) the model can see at once, in tokens (~3,000 words). |
| `-t 2`                 | Use 2 CPU threads.                                                                                             |
| `--parallel 1`         | Answer one question at a time; others wait in line.                                                            |
| `--jinja`              | Use the model's own chat format.                                                                               |
| `--reasoning-budget 0` | Turns off Qwen3's long "thinking" step, so answers come faster.                                                |

Wait for a line like `server is listening on http://127.0.0.1:8081`. Leave it running and open a **second SSH window** for step 6.

If it says an option is unknown (for example `--reasoning-budget`), remove that option and tell me.

## 6. Test it

In the second SSH window:

```bash
# a) Is it alive?
curl -s http://127.0.0.1:8081/health
#  expected: {"status":"ok"}

# b) Ask a question (same API format as OpenAI)
curl -s http://127.0.0.1:8081/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "messages": [
      {"role": "system", "content": "You are a helpful assistant for an environmental test lab. Answer briefly."},
      {"role": "user", "content": "What is a damp heat test, in 3 sentences?"}
    ],
    "max_tokens": 200
  }' | python3 -m json.tool
```

At the end of the answer there is a `"timings"` block:

- `predicted_per_second` is the **speed** (tokens per second; 1 token ≈ ¾ of a word).
- `prompt_per_second` is how fast it **reads** the question.

Write both numbers down.

Also, while it is answering, run `top` in the second window: `llama-server` will use about 200% CPU. Press `q` to quit.

## 7. Chat in the browser (built-in test page)

llama-server has its own chat page. The port is only open on the server, so we reach it through an **SSH tunnel** from your PC.

On **your Windows PC** (PowerShell), use the same address you normally SSH to:

```powershell
ssh -L 8081:127.0.0.1:8081 root@<your-server-address>
```

Keep that window open, then open **http://localhost:8081** in your browser. You are now chatting with the model on the server, and nobody else can reach that page.

Try a few real questions, for example:

- "Explain IP65 in simple words."
- "Write a short polite email asking a customer for the EUT dimensions."
- Paste a short RFQ email text (**not** a confidential/defence one) and ask: "List the tests and quantities asked for."

Press `Ctrl+C` in the first SSH window to stop the server when done.

## 8. Run it as a service (starts on boot, low priority)

Once step 6 works, make it permanent:

```bash
cat > /etc/systemd/system/llm-chat.service <<'EOF'
[Unit]
Description=Labbee local LLM Agent
After=network.target

[Service]
User=llm
Group=llm
ExecStart=/opt/llm/current/llama-server -m /opt/llm/models/Qwen3-1.7B-Q4_K_M.gguf --host 127.0.0.1 --port 8081 -c 4096 -t 2 --parallel 1 --jinja --reasoning-budget 0
Restart=on-failure
RestartSec=5

# Lab Bee (node, MySQL, nginx) always gets the CPU first
Nice=15
CPUWeight=20
IOWeight=20
# Hard memory limit: if the model ever goes above this, only the model is stopped
MemoryMax=3G

# Basic hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadOnlyPaths=/opt/llm

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now llm-chat
systemctl status llm-chat --no-pager     # should show "active (running)"
curl -s http://127.0.0.1:8081/health      # {"status":"ok"}
```

Useful commands:

| What                | Command                                                |
| ------------------- | ------------------------------------------------------ |
| Logs                | `journalctl -u llm-chat -n 50 --no-pager`              |
| Stop / start        | `systemctl stop llm-chat` / `systemctl start llm-chat` |
| Turn off completely | `systemctl disable --now llm-chat`                     |
| RAM in use          | `systemctl status llm-chat` (look at "Memory:")        |

## 9. (Optional) Try the 4B model to compare

```bash
cd /opt/llm/models
wget -O Qwen3-4B-Q4_K_M.gguf https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf
echo "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5  Qwen3-4B-Q4_K_M.gguf" | sha256sum -c -
chown llm:llm Qwen3-4B-Q4_K_M.gguf
```

Then edit `/etc/systemd/system/llm-chat.service`:

- change the model file name to `Qwen3-4B-Q4_K_M.gguf`;
- change `MemoryMax=3G` to `MemoryMax=4500M`.

Apply it with `systemctl daemon-reload && systemctl restart llm-chat`, and ask the same questions as before.

---

## 10. Remove everything (if you decide not to keep it)

This puts the server back exactly as it was before. Lab Bee, nginx, pm2 and MySQL are not touched.

```bash
# 1) stop and remove the service
systemctl disable --now llm-chat 2>/dev/null
rm -f /etc/systemd/system/llm-chat.service
systemctl daemon-reload

# 2) remove the program, the models and the user
rm -rf /opt/llm
userdel llm

# 3) (optional) remove the swap file
swapoff /swapfile
sed -i '\#^/swapfile none swap sw 0 0$#d' /etc/fstab
rm -f /swapfile
rm -f /etc/sysctl.d/99-swappiness.conf
sysctl vm.swappiness=60

# 4) check
free -h                      # Swap: 0B again
ls /opt                      # no "llm" folder
curl -s http://127.0.0.1:8081/health || echo "model is gone"
```

Keeping the swap is also fine. It is harmless and protects MySQL in general.

---

## Send me back

1. The two speed numbers from step 6 (and for the 4B model, if you tried it).
2. How the answers felt: useful, or too weak?
3. Whether Lab Bee felt slower while the model was answering.
4. `free -h` while the service is running.

Then we do **Step 2**: an "Ask Lab Bee (beta)" page inside Lab Bee that talks to this model. The answer appears word by word, and the page is visible only to the users you choose.
