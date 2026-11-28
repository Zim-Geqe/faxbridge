import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import { signAck, type Ack } from './delivery/ack.js';
import { newId, sha256 } from './util.js';

export interface ReceivedDoc {
  receiptId: string;
  filename: string;
  recipient: string;
  sha256: string;
  size: number;
  receivedAt: string;
  ack: Ack;
}

/** Keeps received documents keyed by idempotency key. Persists to `dir` when given so duplicates survive a restart. */
export class ReceivedStore {
  private byKey = new Map<string, ReceivedDoc>();
  constructor(private dir?: string) {
    if (dir) {
      mkdirSync(dir, { recursive: true });
      for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as ReceivedDoc;
        this.byKey.set(d.ack.idempotencyKey, d);
      }
    }
  }
  get(key: string) {
    return this.byKey.get(key);
  }
  put(doc: ReceivedDoc, content: Buffer) {
    this.byKey.set(doc.ack.idempotencyKey, doc);
    if (this.dir) {
      writeFileSync(join(this.dir, `${doc.receiptId}.bin`), content);
      writeFileSync(join(this.dir, `${doc.receiptId}.json`), JSON.stringify(doc));
    }
  }
  list() {
    return [...this.byKey.values()].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const dec = (v: unknown) => {
  try {
    return decodeURIComponent(String(v ?? '')).slice(0, 200);
  } catch {
    return '';
  }
};

/** The "called machine": verifies, stores once, and answers with a signed acknowledgement. */
export function createReceiver(opts: { secret: string; store: ReceivedStore; name?: string; now?: () => Date; maxBytes?: number }): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: opts.maxBytes ?? 12 * 1024 * 1024 });
  const now = opts.now ?? (() => new Date());
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  app.get('/health', async () => ({ ok: true }));

  app.post('/receive', async (req, reply) => {
    const key = String(req.headers['idempotency-key'] ?? '').slice(0, 128);
    const claimed = String(req.headers['x-document-sha256'] ?? '').toLowerCase();
    const body = req.body;
    if (!key || !/^[0-9a-f]{64}$/.test(claimed) || !Buffer.isBuffer(body)) return reply.status(400).send({ error: 'Idempotency-Key, X-Document-Sha256 and a binary body are required' });
    const actual = sha256(body);
    if (actual !== claimed) return reply.status(422).send({ error: 'Hash mismatch: document corrupted in transit', expected: claimed, actual });
    const existing = opts.store.get(key);
    if (existing) return reply.status(200).send({ ack: existing.ack, duplicate: true });
    const ack = signAck(opts.secret, { receiptId: newId(), idempotencyKey: key, sha256: actual, receivedAt: now().toISOString() });
    opts.store.put(
      { receiptId: ack.receiptId, filename: dec(req.headers['x-filename']), recipient: dec(req.headers['x-recipient']), sha256: actual, size: body.length, receivedAt: ack.receivedAt, ack },
      body,
    );
    return reply.status(201).send({ ack, duplicate: false });
  });

  app.get('/', async (_req, reply) => {
    const rows = opts.store.list().map((d) => `<tr><td>${esc(d.receivedAt)}</td><td>${esc(d.filename)}</td><td>${esc(d.recipient)}</td><td>${d.size}</td><td><code>${esc(d.sha256.slice(0, 16))}…</code></td></tr>`).join('');
    return reply.header('content-type', 'text/html; charset=utf-8').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").send(
      `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>Receiving station</title>
<style>body{font:16px system-ui;margin:2rem;background:#faf7f2;color:#1a1a1a}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #d9d3c7;padding:.4rem;text-align:left}code{font-family:ui-monospace,monospace}</style>
<h1>${esc(opts.name ?? 'FaxBridge receiving station')}</h1><p>The answering machine: every document below was hash-checked and acknowledged with a signed receipt. Content is not displayed here.</p>
<table><thead><tr><th>Received</th><th>File</th><th>For</th><th>Bytes</th><th>SHA-256</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing received yet.</td></tr>'}</tbody></table>`,
    );
  });
  return app;
}
