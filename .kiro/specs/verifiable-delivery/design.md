# Design: Verifiable delivery

- `delivery/ack.ts`: `signAck` / `verifyAck` (HMAC-SHA256, constant-time compare).
- `receiver.ts`: Fastify app `createReceiver({secret, store})`; `ReceivedStore` keeps documents and acks keyed by idempotency key, optionally persisted to a directory. `receiver-main.ts` runs it (`npm run receiver`), serving a small status page listing received documents (metadata only).
- `delivery/http-provider.ts`: `HttpReceiverProvider`. `SubmitRequest` gains `content: Buffer`; `accepted` results may carry `ack`, stored in `deliveries.ack`.
- Migration 002 `deliveries.verify_code`, `deliveries.ack`.
- API: `GET /api/verify/:code`, `POST /api/verify/:code` (multipart file) are unauthenticated and limited to 30 requests/min/IP. Receipt gains `transport`, `verifyCode`, `ack`.
- Selection: `DELIVERY_PROVIDER=http-receiver` with `RECEIVER_URL`, `RECEIVER_SECRET`; default stays simulated.
- Limitation: every recipient maps to the one configured receiver; recipient routing is out of scope.
