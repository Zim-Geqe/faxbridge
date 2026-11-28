# Three-minute demo: the fax handshake, resurrected

**Story.** Fax won trust with three behaviours: the called machine answers and confirms, a busy line is retried until it answers, and you keep a transmission report. Email has none of these. FaxBridge rebuilds them in software with a hash-checked document, a signed acknowledgement and a receipt anyone can verify.

**Honesty.** The default delivery mode is *simulated* and labelled everywhere. The demo below uses `http-receiver`: real HTTP delivery to a FaxBridge receiving station, with an HMAC-signed acknowledgement. It is not a telephone fax carrier and every screen says so.

## Setup (once)
```
docker compose up -d postgres
npm install
npm run seed
```
Terminal 1 (server, real delivery, receiver intentionally NOT running):
```
$env:DELIVERY_PROVIDER='http-receiver'; $env:RECEIVER_URL='http://127.0.0.1:4000'; $env:RECEIVER_SECRET='demo-secret'; npm run dev:server
```
Terminal 2: `npm run dev:web` (http://localhost:5173)

## Automated check of the same story
```
$env:RECEIVER_SECRET='demo-secret'; node scripts/demo-live.mjs
```
It uploads `samples/referral-letter.pdf`, approves it, shows the delivery retrying against the dead line, starts the receiving station, and waits for the signed acknowledgement. It then verifies the receipt publicly with the original file (match) and a tampered copy (rejected).

## Manual sequence (about 3 minutes)
1. **0:00** Sign in as `sender@demo.test` / `demo1234`. Upload `samples/referral-letter.pdf`, recipient "Lakeside Cardiology", approver Alex. Fields are read from the PDF; confirm the flagged ones, submit.
2. **0:35** Sign in as `approver@demo.test` (private window). Inbox shows the request. Review the fields beside the document, approve.
3. **1:00** Back as sender: the delivery panel shows "Line busy: receiving station unreachable", attempt rows and a countdown. Nothing is lost.
4. **1:20** Start the receiving station: `$env:RECEIVER_SECRET='demo-secret'; npm run receiver` and open http://127.0.0.1:4000. The next attempt is acknowledged; the document appears on the station page.
5. **1:50** Open the transmission report: hash, attempts, signed receiver acknowledgement, verify code. Press Print.
6. **2:10** Open the verify link signed out. Upload the original: *Match*. Upload an altered copy: *No match*.
7. **2:35** Back in the document, Verify integrity: audit chain and file hash pass. (Optional: change a row in `audit_events`, verify again, it fails.)
8. **2:50** Close on the contrast: email gives none of this.

## What is real and what is not
Real: HTTP transfer, SHA-256 check at the receiver, HMAC acknowledgement, retries and idempotency, public hash verification, audit chain. Not real: any telephone line, third-party carrier, or compliance claim. Every recipient maps to the one configured receiving station.
