# Three-minute demo: the fax handshake, resurrected

**Story.** Fax won trust with three behaviours: the called machine answers and confirms, a busy line is retried until it answers, and you keep a transmission report. Email has none of these. FaxBridge rebuilds them in software with a hash-checked document, a signed acknowledgement and a receipt anyone can verify.

**Honesty.** The live site uses `http-receiver`: real HTTP delivery from FaxBridge to a FaxBridge receiving station, with an HMAC-signed acknowledgement. It is not a telephone fax carrier and the UI says so. The default mode (used in local dev) is *simulated* and labelled everywhere.

## Recording on the live site (https://faxbridge.fastlaneorders.online)

On the live VPS the receiving station is a container named `receiver` in the `faxbridge-prod` stack. "Taking the line down" means stopping that one container. Nothing else on the server is affected.

### Before you press record (once per take)
1. **Terminal.** SSH to the VPS, then:
   ```
   cd /var/www/faxbridge
   docker compose -p faxbridge-prod -f docker-compose.prod.yml stop receiver
   docker compose -p faxbridge-prod -f docker-compose.prod.yml ps      # receiver must NOT be listed as running
   ```
   Then type this and leave it unsent, ready for Enter:
   ```
   docker compose -p faxbridge-prod -f docker-compose.prod.yml start receiver
   ```
   Do not use `up`, `down` or `restart` on camera.
2. **Passwords.** Read `SEED_PASSWORD` once with `grep SEED_PASSWORD .env`, and keep it off screen.
3. **Two browser sessions.** A normal window signed in as `sender@demo.test`, and a private window signed in as `approver@demo.test`. Both on the live URL.
4. **Files on your desktop.** `samples/referral-letter.pdf` and `samples/referral-letter-altered.pdf` (the original plus one appended comment line, so its hash differs).
5. **Rehearse once.** The UI was redesigned by the frontend team after the demo flow was written, so button labels may differ slightly from the script below.

### Timing rule
The sender retries with backoff: roughly 1-2s, 2-4s, 4-8s, 8-16s, 16-32s, then it gives up after the 6th attempt. **Start the receiver within about 20 seconds of approving**, or the delivery will fail permanently. If that happens, it is still a good story: the sender sees "Delivery failed", clicks **Retry delivery**, and it goes through once the line is up. Say so honestly.

### Retake
Stop the receiver again (step 1), upload a new document, and repeat. Each delivery has its own idempotency key, so retakes do not collide.

## Script (about 2:50). Say the quoted words, do the action beside them

| Time | On screen | Say |
|---|---|---|
| 0:00 | Login page of the live site | "Fax is dead, but the reason people still ask for it isn't. A fax machine answered and confirmed, it retried a busy line, and it gave you a transmission report. Email does none of that. FaxBridge brings those three behaviours back." |
| 0:20 | Signed in as sender. New document: upload `referral-letter.pdf`, recipient "Lakeside Cardiology", approver Alex. Open the document and show the extracted fields. | "I'm a clinic administrator sending a referral letter. I upload the PDF and FaxBridge reads it and pulls out the key fields, each with a confidence score. Anything it's unsure about is flagged, and I have to confirm it before the document can go anywhere. Now I submit it for approval." |
| 0:45 | Click confirm on flagged fields, then submit. Switch to the private window (approver). Inbox shows the request. Open it; show the fields beside the document. Approve. | "Now I'm the approver, in a separate session. The request is waiting in my inbox. I can see the extracted fields next to the document, and I approve. That decision is recorded exactly once, even if I double-tap." |
| 1:05 | **Immediately** switch to the sender window on the document page. Show the delivery panel: "line busy" message, attempt rows, countdown. | "Here is the fax behaviour. I've switched off the receiving station, so the line is dead. FaxBridge does not lose the document and does not fail silently. It says the line is busy, counts down to the next attempt, and keeps trying with backoff." |
| 1:25 | Switch to the terminal. Press Enter on the prepared `start receiver` command. Switch back to the document page. | "Now I bring the receiving station back online. On the next attempt it answers." |
| 1:40 | Delivery panel turns to Delivered. Open the transmission report. | "The receiver checks the document's SHA-256 and sends back a signed acknowledgement. Only then does FaxBridge call it delivered. This is the transmission report: the hash, every attempt, and the receiver's signature. Even though we retried, exactly one copy was stored." |
| 2:05 | Copy the verify link. Open it in a new private tab (signed out). Upload `referral-letter.pdf`: Match. Upload `referral-letter-altered.pdf`: No match. | "Anyone with this link can check a file, with no account. The original matches. One changed byte, and it's rejected. The page reveals only the hash. No filename, no recipient, no content." |
| 2:30 | Back on the document. Press **Verify integrity**. | "Every step, including the failed attempts, is in a hash-chained audit trail. Verify integrity recomputes the chain and the stored file's hash, and it passes." |
| 2:42 | Report page or the delivery banner showing "not a telephone fax". | "To be clear, this is real HTTP delivery between FaxBridge and a receiving station, not a telephone line, and every screen says so. We built it with Kiro: specs defined the handshake, steering enforced that honesty rule, and a sub-agent built the report screen. FaxBridge: the fax handshake, rebuilt." |

Word count is about 330 for roughly 2:50 at an unhurried pace. If you run long, cut the double-tap sentence and the Kiro sentence last.

## Shot list notes
- Keep the browser zoom at 110-125% so text is readable at 1080p, and hide bookmarks and extensions.
- Resize one browser window to phone width for two seconds during the report to show it is responsive (only if you checked it first; mobile layout was never confirmed).
- Do not show `.env`, the password, or the VPS prompt history.

## Automated check of the same story (local)
```
docker compose up -d postgres
npm install
npm run seed
$env:DELIVERY_PROVIDER='http-receiver'; $env:RECEIVER_URL='http://127.0.0.1:4000'; $env:RECEIVER_SECRET='demo-secret'; npm run dev:server   # terminal 1
node scripts/demo-live.mjs                                                                                                               # terminal 2 (receiver stays off until the script starts it)
```
It uploads `samples/referral-letter.pdf`, approves it, shows the delivery retrying against the dead line, starts the receiving station itself, waits for the signed acknowledgement, then verifies the receipt publicly with the original file (match) and a tampered copy (rejected).

## What is real and what is not
Real: HTTP transfer, SHA-256 check at the receiver, HMAC acknowledgement, retries and idempotency, public hash verification, audit chain. Not real: any telephone line, third-party carrier, or compliance claim. Every recipient maps to the one configured receiving station.
