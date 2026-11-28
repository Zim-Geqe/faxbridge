# FaxBridge

Store-and-forward document delivery with OCR/AI extraction, human review, approval, retries and a tamper-evident audit trail. **Delivery is simulated** until a real provider is verified; every surface labels it.

## Run locally
```
docker compose up -d postgres     # Postgres on localhost:5433
npm install
npm run seed                      # demo org: sender/approver/admin @demo.test, password demo1234
npm run dev:server                # API + worker on :3000
npm run dev:web                   # web on http://localhost:5173
node scripts/smoke.mjs            # live end-to-end check against the running stack
npm test                          # server tests (need the Postgres container)
```
Synthetic sample documents are in `samples/`. In the upload form, add `busy`, `slow`, `ambiguous`, `down` or `reject` to the recipient address to script simulated delivery behaviour.

## The resurrection, in behaviour
Fax's trust came from the handshake. FaxBridge keeps it: a receiving station verifies the SHA-256 and returns an HMAC-signed acknowledgement; a busy or dead line is retried with backoff, idempotently (exactly one stored copy); the sender gets a printable transmission report; and anyone with its verify code can check a file against the delivered hash without logging in. Walkthrough: [docs/DEMO.md](docs/DEMO.md).

## Delivery modes
- **Simulated (default):** scripted, labelled *Simulated* on every surface.
- **http-receiver:** real HTTP delivery to a FaxBridge receiving station (
pm run receiver). Set DELIVERY_PROVIDER=http-receiver, RECEIVER_URL, RECEIVER_SECRET (see .env.example). This is not a telephone fax carrier.

## Limitations
No telephone or carrier integration. One configured receiver serves all recipients. Images are not OCR'd yet (they go to manual entry). Audit chain is tamper-evident, not tamper-proof. Android is paused. No compliance claims. Synthetic data only.

## How Kiro was used
See [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md).

## AI extraction
Default is a deterministic heuristic extractor. To use any OpenAI-compatible endpoint set `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`. Invalid output falls back to the heuristic and is audited. Use synthetic documents only.

## Layout
`server/` Fastify API + worker · `web/` React app · `.kiro/` specs, steering, hooks.

## For contributors
Frontend team: see [docs/FRONTEND_HANDOFF.md](docs/FRONTEND_HANDOFF.md). Android is paused (drafts in paused/android/, spec in .kiro/specs/android-companion/). License: MIT.

