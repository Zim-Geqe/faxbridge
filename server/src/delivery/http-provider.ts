import type { DeliveryProvider, ProviderStatus, SubmitRequest, SubmitResult } from './provider.js';
import { verifyAck } from './ack.js';

/**
 * Real transmission over HTTP to a FaxBridge receiving station, with a signed acknowledgement.
 * Not a telephone fax and not a third-party carrier.
 */
export class HttpReceiverProvider implements DeliveryProvider {
  name = 'http-receiver';
  simulated = false;
  constructor(private cfg: { url: string; secret: string; timeoutMs?: number }, private fetchFn: typeof fetch = fetch) {}

  async submit(r: SubmitRequest): Promise<SubmitResult> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.cfg.timeoutMs ?? 10_000);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.cfg.url.replace(/\/$/, '')}/receive`, {
        method: 'POST',
        signal: ctl.signal,
        headers: {
          'content-type': 'application/octet-stream',
          'idempotency-key': r.idempotencyKey,
          'x-document-sha256': r.documentSha256,
          'x-filename': encodeURIComponent(r.filename),
          'x-recipient': encodeURIComponent(r.recipientName),
        },
        body: new Uint8Array(r.content),
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') return { kind: 'ambiguous', error: 'Receiver did not answer in time; outcome unknown' };
      const code = e?.cause?.code ?? e?.code ?? 'network error';
      return { kind: 'transient', error: `Line busy: receiving station unreachable (${code})` };
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 200 || res.status === 201) {
      const body: any = await res.json().catch(() => null);
      if (!verifyAck(this.cfg.secret, body?.ack, { idempotencyKey: r.idempotencyKey, sha256: r.documentSha256 })) {
        return { kind: 'transient', error: 'Acknowledgement failed verification' };
      }
      return { kind: 'accepted', providerRef: body.ack.receiptId, ack: body.ack };
    }
    if (res.status === 422) return { kind: 'transient', error: 'Receiver reported a hash mismatch; resending' };
    if (res.status >= 500) return { kind: 'transient', error: `Receiving station error (${res.status})` };
    return { kind: 'permanent', error: `Receiving station refused the document (${res.status})` };
  }

  /** The acknowledgement was verified at submit time, so an accepted delivery is already acknowledged. */
  async getStatus(): Promise<ProviderStatus> {
    return { state: 'delivered', detail: 'Signed acknowledgement from receiving station' };
  }
}
