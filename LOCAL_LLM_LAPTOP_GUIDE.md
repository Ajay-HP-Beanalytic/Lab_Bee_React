# Run the Lab Bee local AI on a GPU laptop (4 GB NVIDIA RTX)

This guide turns your GPU laptop into a small AI server and connects Lab Bee to it. No Lab Bee code changes are needed, only one setting: `LOCAL_LLM_URL`.

Related documents: [LOCAL_LLM_SERVER_GUIDE.md](LOCAL_LLM_SERVER_GUIDE.md) covers the model already running on the Lab Bee server, and [LOCAL_AI_PROGRESS.md](LOCAL_AI_PROGRESS.md) covers overall status.

**Already set up?** Go to [Start it again (daily use)](#start-it-again-daily-use).

**The three machines.** Every step says which one to use.

| Name in this guide | What it is |
|---|---|
| **GPU PC** | The laptop with the 4 GB RTX card. It runs the model. |
| **DEV PC** | The PC where you develop Lab Bee (`d:\Lab_Bee_React`). |
| **SERVER** | srv560733 (62.72.59.80), the live Lab Bee. |

**The plan:**

| Part | What you get | Do it when |
|---|---|---|
| 1. Set up the GPU PC (steps 1–7) | The model answers on the GPU PC itself | First |
| 2. Connect the DEV PC (steps 8–10) | Dev Lab Bee uses the GPU PC over the office network | After part 1 works |
| 3. Connect live Lab Bee (steps 11–15) | labbee.beanalytic.com uses the GPU PC through an SSH tunnel | Only when you are happy with part 2 |

```
Part 2:  Browser -> Dev Lab Bee (DEV PC) --office network--> GPU PC :8081 (llama-server)

Part 3:  Browser -> Lab Bee (SERVER) -> 127.0.0.1:8082 ==SSH tunnel==> GPU PC :8081
                                                        (opened by the GPU PC, so the
                                                         office router needs no change)
```

---

## Choices made, and why

| Choice | Reason |
|---|---|
| **Keep Windows** on the GPU PC | Good enough for a trial, with no reinstall. This guide assumes Windows 11. |
| **llama-server** (llama.cpp), not Ollama | Lab Bee's email comparison calls `/props` and `/tokenize`, which are llama-server addresses. |
| **Qwen3.5-4B**, Q4_K_M | About the largest good model that fits a 4 GB card. Apache-2.0 licence, so commercial use is allowed. |
| **16,384 token context** | An average email needs about 7,000 tokens, plus the answer. |
| **Thinking turned off** | Much faster answers, and Lab Bee expects direct answers. |

**Expected video memory (calculated, not yet measured on your card):**

| Part | Size |
|---|---|
| Model file | about 2.55 GiB |
| 16k context, stored at 8 bits | about 0.3 GiB |
| Working memory | about 0.3 GiB |
| **Total** | **about 3.2 GiB of 4 GiB** |

It fits, but tightly. If something else is using the card, llama-server moves part of the model to normal RAM. It still works, only slower.

**Expected speed:** roughly 20–45 tokens/s writing, depending on the card. This is an estimate. The SERVER's model was measured at 17 tokens/s, and it is a smaller model (1.7B). You will measure the real speed in step 6.

---

# Part 1: set up the GPU PC

Do all of Part 1 **on the GPU PC**. Use **PowerShell**. Where a step says *Administrator*, right-click Start and choose "Terminal (Admin)".

## 1. Check the machine

```powershell
nvidia-smi
Get-PSDrive C | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB)}}
[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB)
```

| Check | Needed |
|---|---|
| `nvidia-smi` shows the RTX card and about `4096MiB` | Yes. If the command is missing, install the driver from nvidia.com/drivers and restart. |
| "CUDA Version" at the top right of `nvidia-smi` | **12.4 or higher**. If it is lower, update the driver. |
| Free disk on C: | 10 GB or more |
| RAM | 8 GB works, 16 GB is better |

You do not need to install the CUDA toolkit. The download in step 3 includes the files it needs.

## 2. Keep it awake (Administrator)

A sleeping laptop means Ask Lab Bee shows "Offline". These commands stop sleep, and stop it sleeping when the lid closes, while it is on mains power:

```powershell
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0
powercfg /setactive SCHEME_CURRENT
```

Also:
- Keep the charger connected. On battery the GPU slows down a lot.
- Leave space around the air vents. Keep the lid open if it gets hot.
- If the laptop maker's app has a battery limit (80%), turn it on.
- Set **Windows Update → Advanced options → Active hours** to your working hours.
- Customer text will pass through this machine, so turn on disk encryption (**Settings → Privacy & security → Device encryption** or BitLocker) and use a strong Windows password.

## 3. Download llama.cpp

This is release **b12977** (stable v1.1.1, 4 Dec 2026), CUDA 12.4 build. Two files, about 770 MB together.

```powershell
New-Item -ItemType Directory -Force C:\llm\bin, C:\llm\models, C:\llm\logs, C:\llm\download | Out-Null
cd C:\llm\download

curl.exe -L -O https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cuda-12.4-x64.zip
curl.exe -L -O https://github.com/ggml-org/llama.cpp/releases/download/b12977/cudart-llama-bin-win-cuda-12.4-x64.zip

Get-FileHash *.zip | Format-List Path, Hash
```

The hashes must match these (capital or small letters don't matter). **If one differs, stop** and download it again.

| File | SHA-256 |
|---|---|
| `llama-b12977-bin-win-cuda-12.4-x64.zip` | `0a95aeee1a1289fb88b982f40885d9a404a5d924d127c8f8b75e6242a24a9591` |
| `cudart-llama-bin-win-cuda-12.4-x64.zip` | `8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6` |

Unpack **both into the same folder**:

```powershell
Expand-Archive llama-b12977-bin-win-cuda-12.4-x64.zip C:\llm\bin -Force
Expand-Archive cudart-llama-bin-win-cuda-12.4-x64.zip C:\llm\bin -Force
Get-ChildItem C:\llm\bin -Recurse -Filter llama-server.exe | Select-Object FullName
C:\llm\bin\llama-server.exe --version
C:\llm\bin\llama-server.exe --list-devices
```

`--version` should show build 12977. `--list-devices` must show a **CUDA0** line with your RTX card. If it doesn't, see [Troubleshooting](#troubleshooting).

## 4. Download the model (2.74 GB)

```powershell
cd C:\llm\models
curl.exe -L -O https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf
(Get-FileHash Qwen3.5-4B-Q4_K_M.gguf).Hash
```

It must be `00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4`.

## 5. Create the start script

This creates `C:\llm\start-llm.ps1`. Paste the whole block:

```powershell
@'
# Lab Bee local model: starts llama-server and starts it again if it stops
$dir   = 'C:\llm'
$model = 'Qwen3.5-4B-Q4_K_M.gguf'
$bind  = '127.0.0.1'      # Part 2 (office network): '0.0.0.0'    Parts 1 and 3: '127.0.0.1'
$log   = "$dir\logs\llm.log"

$options = @(
  '-m', "$dir\models\$model",
  '--host', $bind, '--port', '8081',
  '-c', '16384', '--parallel', '1',
  '-fa', 'on', '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0',
  '-fitt', '256',
  '--jinja', '--reasoning', 'off',
  '--cache-ram', '1024',
  '--no-ui', '--no-slots', '--offline', '--cors-origins', 'localhost',
  '--log-file', $log
)

while ($true) {
  if (Test-Path $log) { Move-Item $log "$dir\logs\llm.previous.log" -Force }
  & "$dir\bin\llama-server.exe" @options
  Start-Sleep -Seconds 5
}
'@ | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
```

| Option | Meaning |
|---|---|
| `--host 127.0.0.1` | Only this PC can reach the model. You change this in step 8. |
| `-c 16384` | Context in tokens: question + history + answer |
| `--parallel 1` | One answer at a time; others wait |
| `-fa on`, `--cache-type-k/v q8_0` | Store the context at 8 bits, which halves its memory |
| `-fitt 256` | Put as much of the model on the GPU as fits, leaving 256 MB free. The default leaves 1 GB, too much on a 4 GB card. |
| `--reasoning off` | No long "thinking" before the answer |
| `--cache-ram 1024` | Use at most 1 GB of RAM to remember past prompts (the default is 8 GB) |
| `--no-ui`, `--no-slots` | Turn off the built-in chat page, and a monitoring address that could expose prompts |
| `--offline` | The model program never goes online itself |
| `--cors-origins localhost` | Websites open in a browser cannot use the model |

## 6. Run it and measure

Start it, and leave this window open:

```powershell
powershell -ExecutionPolicy Bypass -File C:\llm\start-llm.ps1
```

Wait for `server is listening on http://127.0.0.1:8081`. Then, in a **second** PowerShell window:

```powershell
curl.exe -s http://127.0.0.1:8081/health                              # {"status":"ok"}
(Invoke-RestMethod http://127.0.0.1:8081/props).default_generation_settings.n_ctx     # 16384

$body = @{ messages = @(@{ role='user'; content='What is a damp heat test for electronic equipment? Answer in 5 sentences.' }); max_tokens = 300 } | ConvertTo-Json -Depth 5
$r = Invoke-RestMethod http://127.0.0.1:8081/v1/chat/completions -Method Post -ContentType 'application/json' -Body $body
$r.choices[0].message.content
$r.timings | Select-Object prompt_per_second, predicted_per_second

nvidia-smi
```

Write your numbers here:

| Measure | SERVER (Qwen3-1.7B, CPU) | GPU PC (Qwen3.5-4B) |
|---|---|---|
| Reading, `prompt_per_second` | 38 | 53.7 on a one-line question; 450 to 1,180 on new 1,100 to 1,900-token emails |
| Writing, `predicted_per_second` | 17 | 40.8 (33 to 39 on emails) |
| Video memory used (`nvidia-smi`) | none | 3,093 of 4,096 MiB (RTX 3050 Laptop) |

If writing is slower than about 15 tokens/s, part of the model is probably in normal RAM. Check the charger, close other programs that use the GPU, and restart the script.

Stop it with **Ctrl+C**, or by closing the first window.

## 7. Start it automatically

This starts the model, hidden, whenever **you log in** to the GPU PC. Run it as *Administrator*, from the same Windows account that will stay logged in:

```powershell
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\llm\start-llm.ps1'
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'LabBee LLM' -Action $a -Trigger $t -Settings $s

Start-ScheduledTask 'LabBee LLM'
Start-Sleep 20
curl.exe -s http://127.0.0.1:8081/health
```

Locking the screen (Win+L) is fine; the model keeps running. After a restart, for example after a Windows update, **someone must log in once**.

**Commands you will use later:**

| What | Command (on the GPU PC) |
|---|---|
| Start | `Start-ScheduledTask 'LabBee LLM'` |
| Stop | `Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue \| Stop-Process` |
| Restart (after editing the script) | Stop, then Start |
| Health | `curl.exe -s http://127.0.0.1:8081/health` |
| Log | `Get-Content C:\llm\logs\llm.log -Tail 40` |
| GPU use and temperature | `nvidia-smi` |

**Part 1 is done when** the health check says `ok` after you restart the GPU PC and log in.

---

# Part 2: connect dev Lab Bee

Both PCs must be on the same office network. Don't use guest Wi-Fi, which usually blocks PCs from reaching each other.

> **About safety in this part.** The model has no password here, because some of Lab Bee's calls to it don't send one. The firewall rule in step 8 is what protects it: only your DEV PC's address is let in. The text also travels unencrypted inside the office network, so do this only on a network you trust, never on public Wi-Fi.

## 8. Open the port, for the DEV PC only

> **Check the machine first.** 8a is on the DEV PC. 8b to 8d are all on the **GPU PC**. If `Test-Path C:\llm` says `False`, you are on the wrong one.

**8a. On the DEV PC:** its address is **`192.168.0.122`** (Wi-Fi, found on 14 Dec 2026). To check it again later, run the command below. Ignore the `172.x` address, which belongs to WSL.

```powershell
ipconfig | Select-String IPv4
```

**8b. On the GPU PC** (Administrator): find its own address, and write it down for step 9. It should also start with `192.168.0.`

```powershell
Test-Path C:\llm                       # must say True
ipconfig | Select-String IPv4
```

**8c. On the GPU PC** (Administrator): let in the DEV PC only. Do this *before* 8d, so that Windows doesn't ask its own firewall question:

```powershell
New-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)' -Direction Inbound -Action Allow `
  -Program 'C:\llm\bin\llama-server.exe' -Protocol TCP -LocalPort 8081 -RemoteAddress 192.168.0.122
```

**8d. On the GPU PC** (Administrator): let the model listen on the network, then restart it:

```powershell
(Get-Content C:\llm\start-llm.ps1) -replace "^\`$bind  = '127.0.0.1'", "`$bind  = '0.0.0.0'" | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
Select-String '^\$bind' C:\llm\start-llm.ps1        # must show '0.0.0.0'

Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Start-ScheduledTask 'LabBee LLM'
Start-Sleep 20
curl.exe -s http://127.0.0.1:8081/health            # {"status":"ok"}
```

If Windows still shows a firewall question, **don't click Allow or Cancel without reading the firewall row in [Troubleshooting](#troubleshooting)**.

Office addresses can change. Ask whoever manages the router to reserve a fixed address for both PCs. If the DEV PC's address changes, run this on the GPU PC (Administrator) with the new one:

```powershell
Set-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)' -RemoteAddress 192.168.0.122
```

## 9. Point dev Lab Bee at the GPU PC

All of this is **on the DEV PC**. The GPU PC was at **`192.168.0.135`** on 14 Dec 2026; if 8b shows another address now, use that one. First test the connection:

```powershell
curl.exe -s http://192.168.0.135:8081/health          # {"status":"ok"}
```

Then add this line to `Backend/.env.development`:

```
LOCAL_LLM_URL=http://192.168.0.135:8081
```

No `/v1` and no quotes. Restart the backend: press Ctrl+C in its window and run `npm start` again. The setting is only read at start.

Don't commit `.env.development`.

## 10. Test in Lab Bee

1. **Ask Lab Bee (beta)**, `/ask_lab_bee`, as an Administration user:
   - the chip shows **Online · Qwen3.5-4B-Q4_K_M**;
   - ask a question: the answer appears word by word;
   - press **Stop** in the middle, then try **New chat**.
2. **Check the facts.** Ask five test questions you know the answers to. Small models write confidently and can still be wrong. In our trial, an even smaller Qwen3.5 (0.8B) described a damp heat test as a *blood test*. Never copy a clause, limit or duration from the chat without checking the standard.
3. **Claude vs Local AI (temp)**, `/ai_compare` (the Claude button is hidden while `AI_PROVIDER=local`; only older emails that Claude had read are listed):
   - pick a short email first, then click **Analyze with local model**;
   - then do 10–20 varied emails and mark each one Good, Partly or Wrong;
   - note the seconds each one takes.
4. **Watch the GPU PC** with `nvidia-smi -l 5` during a run. Above about 85 °C for long periods, improve the cooling.

**What the local model gets on the comparison page:** text only, so scanned PDFs and images are not read. Long emails are cut to fit, and the result says so. Emails caught by the confidentiality check are not sent to it, the same rule as for Claude.

**Part 2 is done when** the chat and at least one email comparison both work.

---

# Start it again (daily use)

Use this after a restart or shutdown, once Parts 1 and 2 are done. The downloads, firewall rule and `.env` changes don't need repeating. If you have done Part 3, the DEV PC connects differently: see [Dev after Part 3](#dev-after-part-3).

**1. GPU PC (first).** Connect the charger and log in to Windows. The model starts by itself (step 7). Wait about 20 seconds, then check:

```powershell
curl.exe -s http://127.0.0.1:8081/health            # {"status":"ok"}
```

If it doesn't say `ok`, start it and check again:

```powershell
Start-ScheduledTask 'LabBee LLM'
```

If it says the task doesn't exist, step 7 was not done. Do step 7, or run this and keep the window open:

```powershell
powershell -ExecutionPolicy Bypass -File C:\llm\start-llm.ps1
```

**2. DEV PC.** Check that it can reach the GPU PC:

```powershell
curl.exe -s http://192.168.0.135:8081/health         # {"status":"ok"}
```

Then start Lab Bee, backend and frontend together:

```powershell
cd d:\Lab_Bee_React
npm run dev
```

Ask Lab Bee should show **Online · Qwen3.5-4B-Q4_K_M**.

**To stop:** on the DEV PC, press Ctrl+C in the `npm run dev` window. On the GPU PC, use the Stop command in [step 7](#7-start-it-automatically).

**If the GPU PC says `ok` but the DEV PC can't connect,** an office address has probably changed. Run `ipconfig | Select-String IPv4` on both PCs:

| PC | Address on 15 Dec 2026 | If it changed |
|---|---|---|
| GPU PC | `192.168.0.135` | Update `LOCAL_LLM_URL` in `Backend/.env.development` and restart the backend (step 9) |
| DEV PC | `192.168.0.122` | Update the firewall rule on the GPU PC (last command in step 8) |

If neither changed, see [Troubleshooting](#troubleshooting).

---

# Part 3: connect live Lab Bee (optional)

The SERVER cannot reach into your office network, so the GPU PC opens an **SSH tunnel** to the SERVER and keeps it open. The result:
- nothing is opened on the office router;
- everything is encrypted;
- on the SERVER, the model appears at `127.0.0.1:8082`, which the internet cannot reach.

The SERVER's own model stays on port 8081, so you can go back at any time.

**Know this before you start:** when the GPU PC is off, asleep or without internet, live Ask Lab Bee shows **Offline**. It does not switch to the SERVER's model by itself. The rest of Lab Bee is not affected.

## 11. Create a key on the GPU PC

**On the GPU PC**, in the Windows account that stays logged in, not as Administrator:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.ssh" | Out-Null
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\labbee_tunnel" -C "labbee-gpu-tunnel"
#   press Enter twice (no passphrase, because it must connect without a person)

Get-Content "$env:USERPROFILE\.ssh\labbee_tunnel.pub"
```

Copy the line it prints (`ssh-ed25519 AAAA... labbee-gpu-tunnel`). That is the public key. Never copy or send the file without `.pub`.

## 12. Create a tunnel-only user on the SERVER

**On the SERVER** (`ssh root@62.72.59.80`). This user cannot log in or run commands. It can only offer port 8082.

```bash
ss -ltnp | grep 8082                     # must print nothing
grep -rE "^(AllowUsers|AllowGroups)" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/   # normally prints nothing; if not, add llmtunnel to that list

useradd --create-home --shell /usr/sbin/nologin llmtunnel
install -d -m 700 -o llmtunnel -g llmtunnel /home/llmtunnel/.ssh
nano /home/llmtunnel/.ssh/authorized_keys          # paste the public key line, save
chown llmtunnel:llmtunnel /home/llmtunnel/.ssh/authorized_keys
chmod 600 /home/llmtunnel/.ssh/authorized_keys

cat > /etc/ssh/sshd_config.d/60-llmtunnel.conf <<'EOF'
Match User llmtunnel
    AuthenticationMethods publickey
    AllowTcpForwarding remote
    PermitListen 127.0.0.1:8082
    X11Forwarding no
    AllowAgentForwarding no
    PermitTTY no
    ForceCommand /usr/sbin/nologin
    ClientAliveInterval 30
    ClientAliveCountMax 3
EOF

sshd -t && echo "config OK"
```

**Only if it says `config OK`**, reload. Keep this SSH window open until you have checked, in a second window, that you can still log in as root.

```bash
systemctl reload ssh
sshd -T -C user=llmtunnel,host=x,addr=1.2.3.4 | grep -iE "allowtcpforwarding|permitlisten"
#   allowtcpforwarding remote
#   permitlisten 127.0.0.1:8082
```

## 13. Open the tunnel from the GPU PC

First close the office-network access from step 8; the tunnel doesn't need it. **On the GPU PC** (Administrator):

```powershell
(Get-Content C:\llm\start-llm.ps1) -replace "^\`$bind  = '0.0.0.0'", "`$bind  = '127.0.0.1'" | Set-Content C:\llm\start-llm.ps1 -Encoding utf8
Select-String '^\$bind' C:\llm\start-llm.ps1        # must show '127.0.0.1'
Remove-NetFirewallRule -DisplayName 'LabBee LLM (dev PC only)'
Stop-ScheduledTask 'LabBee LLM'; Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Start-ScheduledTask 'LabBee LLM'
```

Dev Lab Bee can still reach the model after this; see [Dev after Part 3](#dev-after-part-3).

Now connect once by hand, in a **normal** (not Administrator) window:

```powershell
ssh -N -T -i "$env:USERPROFILE\.ssh\labbee_tunnel" -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -R 127.0.0.1:8082:127.0.0.1:8081 llmtunnel@62.72.59.80
```

The first time, it asks about the SERVER's fingerprint. Type `yes` **only** if it is `SHA256:n1TxLYZtO/zmGXMo3LZXmAIsP7gMt3fbmvBPkm5CrQg`. After that the window stays silent, which means the tunnel is open.

Check **on the SERVER**:

```bash
curl -s http://127.0.0.1:8082/health; echo        # {"status":"ok"}
curl -s http://127.0.0.1:8082/v1/models | grep -o 'Qwen[^"]*' | head -1     # Qwen3.5-4B-Q4_K_M.gguf
ss -ltn | grep 8082                                # must show 127.0.0.1:8082, never 0.0.0.0:8082
```

If all three are right, press Ctrl+C on the GPU PC and make it permanent.

**Tunnel script** (it connects again by itself after a network drop):

```powershell
@'
# Lab Bee: keeps the SSH tunnel to the server open
while ($true) {
  ssh -N -T -i "$env:USERPROFILE\.ssh\labbee_tunnel" -o IdentitiesOnly=yes -o BatchMode=yes `
    -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes `
    -o ServerAliveInterval=30 -o ServerAliveCountMax=3 `
    -R 127.0.0.1:8082:127.0.0.1:8081 llmtunnel@62.72.59.80
  Start-Sleep -Seconds 15
}
'@ | Set-Content C:\llm\start-tunnel.ps1 -Encoding utf8
```

**Start it at login** (Administrator):

```powershell
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\llm\start-tunnel.ps1'
$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'LabBee Tunnel' -Action $a -Trigger $t -Settings $s
Start-ScheduledTask 'LabBee Tunnel'
```

Run the three checks on the SERVER again. After a sudden network drop, reconnecting can take about two minutes, because the SERVER first has to notice that the old connection is gone.

## 14. Switch live Lab Bee to the GPU PC

The live site needs the version of Lab Bee that has the Ask Lab Bee page. **On the SERVER**:

```bash
cd ~/Lab_Bee_React/Backend
cp .env.production ~/env.production.backup          # a copy, outside the repo
nano .env.production                                # add:  LOCAL_LLM_URL=http://127.0.0.1:8082
pm2 restart labbee --update-env
```

Don't commit `.env.production`. Open Ask Lab Bee on the live site: it should show **Online · Qwen3.5-4B-Q4_K_M**.

## 15. Go back to the SERVER's own model

Remove the `LOCAL_LLM_URL` line, run `pm2 restart labbee --update-env`, and check that the old model is running with `systemctl is-active llm-chat`. Lab Bee is then exactly as before.

### Dev after Part 3

**On the DEV PC**, open a tunnel to the SERVER and keep the window open:

```powershell
ssh -L 8083:127.0.0.1:8082 root@62.72.59.80
```

Then set `LOCAL_LLM_URL=http://127.0.0.1:8083` in `Backend/.env.development` and restart the backend.

---

# Reference

## Lab Bee uses only the local AI (decided 14 Dec 2026)

No customer text goes to Claude any more. The setting is `AI_PROVIDER` in the backend .env file:

| Value | Meaning |
|---|---|
| `local`, or not set | Everything uses the model at `LOCAL_LLM_URL`. Claude is blocked in the code. |
| `claude` | Claude is used again |

| Feature | How the local AI does it |
|---|---|
| Email reading | Two steps: sort the email, then read the details. A standard or method that is not written in the email is removed. |
| Send to AI (confidential enquiries) | The same local reading, only after a person clicks it |
| Test type and values (Tests & hours) | One test at a time. Durations, temperatures and cycles the customer did not write are removed and named in the note. |
| Customer details, NABL scope suggestions | Same screens as before, checked by staff |

**When the GPU PC is off:** new emails wait, and are read when it is back. Waiting does not use up their three attempts.

**Not read:** scanned PDFs, images, and old .doc/.xls files. The email's attachment notes say so.

**Live site:** it still runs the older version with Claude until this is deployed. Before deploying, finish Part 3 (tunnel), and add both `LOCAL_LLM_URL=http://127.0.0.1:8082` and `AI_PROVIDER=local` to the server's `.env.production`. Without the tunnel, emails wait and are not read.

**After the split into two steps (14 Dec 2026, compared with Claude's earlier answers):**

| Check | Result |
|---|---|
| Sorting 61 stored emails | 55 the same as Claude, no enquiry missed, 2 extra emails sent to staff |
| Full reading of 27 emails | 23 sorted the same, 119 tests listed where Claude listed 125, no made-up standards |
| Time per email | Usually 9 to 31 seconds, up to about 140 seconds for an enquiry with 39 tests |
| Still weak | Can merge two tests into one, miss a standard, or put it on the wrong test. Staff must check. |

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `--list-devices` shows no CUDA device | The second zip (`cudart-...`) wasn't unpacked into `C:\llm\bin`, or the driver is too old. Check that `nvidia-smi` shows CUDA 12.4 or higher. |
| A `VCRUNTIME140.dll` or `MSVCP140.dll` error | Install the latest "Microsoft Visual C++ Redistributable (x64)" from Microsoft. |
| `out of memory` when starting | Close games, browsers with video, and other programs using the GPU (`nvidia-smi` lists them). Then try `'-c', '12288'` in the script. If that fails, use the smaller model below. |
| Very slow answers | Charger disconnected, laptop too hot, or part of the model is in RAM. Check `nvidia-smi` during an answer: GPU use should be high. |
| Works on the GPU PC, but not from the DEV PC | Check in this order: `$bind` is `0.0.0.0`; both PCs are on the same network; the DEV PC's address still matches the firewall rule; no VPN is on. |
| Windows asks to allow `llama-server` through the firewall | **Allow** opens it to every PC on the network. **Cancel** creates a blocking rule that beats your step 8 rule. Either way, delete the rules Windows made with the command below, then do step 8 again. |
| Ask Lab Bee shows **Offline** | In order: health on the GPU PC; then from the DEV PC or SERVER (port 8081 or 8082); then the `LOCAL_LLM_URL` spelling; then whether the backend was restarted. |
| Comparison page says "systemctl start llm-chat on the server" | That message was written for the SERVER's model. Here it means the GPU PC can't be reached. |
| Comparison: "answer was cut off at ... tokens" or "did not return valid JSON" | The answer may use all the room the email leaves in the context, so either the enquiry is very large or the model rambled. Run it once more. If it happens again, mark that email Wrong, with a note. |
| Tunnel: `remote port forwarding failed` | The old connection is still held on the SERVER. Wait two minutes. If it stays, run `ss -ltnp \| grep 8082` on the SERVER. |
| Tunnel: `Permission denied (publickey)` | The key line in `authorized_keys` is incomplete or split over two lines, or the owner and permissions from step 12 are wrong. |
| Tunnel: `Host key verification failed` | Connect once by hand (step 13) from the same Windows account. If it says the key has *changed*, stop and check the fingerprint first. |

Delete every firewall rule for llama-server (Administrator):

```powershell
Get-NetFirewallApplicationFilter | Where-Object Program -like '*llama-server.exe' | Get-NetFirewallRule | Remove-NetFirewallRule
```

## Use a smaller model

Qwen3-1.7B is the model the SERVER uses. It needs about half the memory and is faster, but its answers are weaker:

```powershell
cd C:\llm\models
curl.exe -L -O https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf
(Get-FileHash Qwen3-1.7B-Q4_K_M.gguf).Hash    # d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5
```

Change `$model` in `C:\llm\start-llm.ps1` to the new file name, then stop and start the task. Lab Bee picks up the new name within a minute.

## Remove everything

**GPU PC** (Administrator):

```powershell
'LabBee Tunnel', 'LabBee LLM' | ForEach-Object {
  Stop-ScheduledTask $_ -ErrorAction SilentlyContinue
  Unregister-ScheduledTask $_ -Confirm:$false -ErrorAction SilentlyContinue
}
Get-Process llama-server -ErrorAction SilentlyContinue | Stop-Process
Get-NetFirewallRule -DisplayName 'LabBee LLM*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Remove-Item C:\llm -Recurse -Force
Remove-Item "$env:USERPROFILE\.ssh\labbee_tunnel*"
```

Restart the GPU PC afterwards, so that no tunnel is left open.

**SERVER** (only if you did Part 3; do step 15 first):

```bash
rm /etc/ssh/sshd_config.d/60-llmtunnel.conf && sshd -t && systemctl reload ssh
pkill -u llmtunnel; userdel -r llmtunnel
```

**DEV PC:** remove the `LOCAL_LLM_URL` line from `Backend/.env.development`.

If the GPU PC is ever lost or stolen, run the SERVER commands straight away. They cancel its key.

## What was tested while writing this (14 Dec 2026)

| Tested | Result |
|---|---|
| The same llama.cpp release (b12977, CPU build) with these options, and the start script | Works, and the script restarts the model after a crash |
| Ask Lab Bee's type of streamed chat call | Works |
| Lab Bee's email reader: context size, token count, JSON answer | Connects and reads 16,384. With a tiny 0.8B model, one of three answers was cut off at the limit; the other two finished. |
| Prompts in the log file | Not written there at the normal log level |
| API key on llama-server | Lab Bee's `/props`, `/v1/models` and `/tokenize` calls are refused, which is why this guide uses the firewall and the tunnel instead |

**First test with the GPU PC (Qwen3.5-4B, from the DEV PC over the office network), before email reading was split into two steps:**

| Tested | Result |
|---|---|
| Chat | First word after 0.6 s |
| Five made-up emails (enquiry, slot request, MTBF service, invoice, long EMI enquiry) | All five classified correctly, 6 to 23 seconds each |
| Weak points | Sometimes drops a duration, and lists things as missing that the email does give. |
| Fixed in `localIntakeAgent.js` | The model now sees the field descriptions (EMI tests were labelled "electrical"), and the answer is no longer limited to 3,000 tokens. |
| One real enquiry with 39 tests | All 39 tests found, the same names as Claude, in 141 seconds. Weak: every test was labelled "environmental", and 14 items were listed where Claude listed 10. |

**Not tested yet:** more real customer emails, and the SSH tunnel (Part 3).
