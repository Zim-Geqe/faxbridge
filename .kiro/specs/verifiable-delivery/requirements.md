# Requirements: Verifiable delivery (the fax handshake, resurrected)

Fax's strengths: the called machine answers and confirms, the sender gets a transmission report, and a busy line is retried until it answers. This feature makes that real in software without pretending to be a telephone carrier.

## R1 Receiving station
1. A standalone receiving station SHALL accept a document with an `Idempotency-Key` and `X-Document-Sha256`, recompute the hash, and reject a mismatch with 422 without storing anything.
2. On success it SHALL return an acknowledgement `{receiptId, idempotencyKey, sha256, receivedAt, signature}` where `signature` is an HMAC-SHA256 over those fields with a shared secret.
3. A repeated key SHALL return the original acknowledgement and SHALL NOT store the document twice, including after a restart.

## R2 Real delivery provider
1. `HttpReceiverProvider` SHALL implement `DeliveryProvider` with `simulated = false`.
2. Connection failure and 5xx SHALL be transient; timeout after sending SHALL be ambiguous; other 4xx SHALL be permanent; a hash-mismatch report SHALL be transient.
3. The provider SHALL accept only an acknowledgement whose signature and hash match; otherwise the attempt SHALL be transient.
4. WHEN the receiver is unreachable THEN the existing retry/backoff SHALL apply, and WHEN it returns THEN the document SHALL be delivered with exactly one stored copy.

## R3 Verifiable receipt
1. Each delivery SHALL have an unguessable verify code.
2. The receipt SHALL include the transport (`simulated` or `http-receiver`), the verify code, and for real deliveries the receiver's signed acknowledgement.
3. A public, rate-limited endpoint SHALL let anyone with the code fetch minimal report data (hash, delivery time, attempts, transport) and check an uploaded file against the delivered hash. It SHALL NOT reveal the filename, recipient or content.
4. An unknown code SHALL return 404.

## R4 Honesty
Real deliveries SHALL say "Delivered over HTTP to a FaxBridge receiving station. This is not a telephone fax transmission." Simulated deliveries keep their Simulated label.
