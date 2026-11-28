import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signAck, verifyAck } from '../src/delivery/ack.js';
import { HttpReceiverProvider } from '../src/delivery/http-provider.js';
import { createReceiver, ReceivedStore } from '../src/receiver.js';
import { sha256 } from '../src/util.js';
import { runWorkerTick } from '../src/worker.js';
import { auth, getDoc, multipartBody, setup, toAwaitingApproval, SAMPLE_TEXT, type Ctx } from './helpers.js';

const SECRET = 'test-shared-secret';
const body = Buffer.from(SAMPLE_TEXT);
const hdr = (key: string, hash = sha256(body)) => ({ 'content-type': 'application/octet-stream', 'idempotency-key': key, 'x-document-sha256': hash, 'x-filename': 'a.txt', 'x-recipient': 'R' });

describe('R1 receiving station', () => {
  it('stores once, returns a signed ack, and replays the original ack for a duplicate key', async () => {
    const store = new ReceivedStore();
    const rx = createReceiver({ secret: SECRET, store });
    const a = await rx.inject({ method: 'POST', url: '/receive', headers: hdr('k1'), payload: body });
    const b = await rx.inject({ method: 'POST', url: '/receive', headers: hdr('k1'), payload: body });
    expect(a.statusCode).toBe(201);
    expect(b.statusCode).toBe(200);
    expect(b.json().duplicate).toBe(true);
    expect(b.json().ack).toEqual(a.json().ack);
    expect(store.list()).toHaveLength(1);
    expect(verifyAck(SECRET, a.json().ack, { idempotencyKey: 'k1', sha256: sha256(body) })).toBe(true);
  });
  it('rejects a hash mismatch without storing', async () => {
    const store = new ReceivedStore();
    const rx = createReceiver({ secret: SECRET, store });
    const r = await rx.inject({ method: 'POST', url: '/receive', headers: hdr('k2', sha256(Buffer.from('other'))), payload: body });
    expect(r.statusCode).toBe(422);
    expect(store.list()).toHaveLength(0);
  });
  it('rejects ack forgery: wrong secret, altered hash, wrong key', () => {
    const ack = signAck(SECRET, { receiptId: 'r', idempotencyKey: 'k', sha256: 'a'.repeat(64), receivedAt: 'now' });
    expect(verifyAck(SECRET, ack, { idempotencyKey: 'k', sha256: 'a'.repeat(64) })).toBe(true);
    expect(verifyAck('other-secret', ack, { idempotencyKey: 'k', sha256: 'a'.repeat(64) })).toBe(false);
    expect(verifyAck(SECRET, { ...ack, sha256: 'b'.repeat(64) }, { idempotencyKey: 'k', sha256: 'b'.repeat(64) })).toBe(false);
    expect(verifyAck(SECRET, ack, { idempotencyKey: 'other', sha256: 'a'.repeat(64) })).toBe(false);
    expect(verifyAck(SECRET, null, { idempotencyKey: 'k', sha256: 'a' })).toBe(false);
  });
});

describe('R2 provider error mapping', () => {
  const req = { deliveryId: 'd', idempotencyKey: 'k', attempt: 1, recipientName: 'R', recipientAddress: 'x', filename: 'a.txt', documentSha256: sha256(body), content: body };
  const prov = (f: any) => new HttpReceiverProvider({ url: 'http://x.test', secret: SECRET }, f);
  it('maps timeout to ambiguous, refused connection to transient, 4xx to permanent, 5xx to transient', async () => {
    expect((await prov(async () => { throw Object.assign(new Error('t'), { name: 'AbortError' }); }).submit(req)).kind).toBe('ambiguous');
    expect((await prov(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); }).submit(req)).kind).toBe('transient');
    expect((await prov(async () => new Response('{}', { status: 403 })).submit(req)).kind).toBe('permanent');
    expect((await prov(async () => new Response('{}', { status: 503 })).submit(req)).kind).toBe('transient');
  });
  it('rejects a forged acknowledgement', async () => {
    const forged = signAck('attacker-secret', { receiptId: 'r', idempotencyKey: 'k', sha256: sha256(body), receivedAt: 'now' });
    const r = await prov(async () => new Response(JSON.stringify({ ack: forged }), { status: 201 })).submit(req);
    expect(r).toMatchObject({ kind: 'transient', error: expect.stringMatching(/verification/) });
  });
});

describe('R2/R3 end to end over real HTTP', () => {
  let ctx: Ctx;
  let store: ReceivedStore;
  let rx: ReturnType<typeof createReceiver>;
  let port: number;
  const start = async () => {
    rx = createReceiver({ secret: SECRET, store });
    await rx.listen({ port, host: '127.0.0.1' });
  };
  beforeAll(async () => {
    store = new ReceivedStore();
    rx = createReceiver({ secret: SECRET, store });
    await rx.listen({ port: 0, host: '127.0.0.1' });
    port = (rx.server.address() as any).port;
    ctx = await setup({ provider: new HttpReceiverProvider({ url: `http://127.0.0.1:${port}`, secret: SECRET, timeoutMs: 3000 }) });
  });
  afterAll(async () => { await rx.close().catch(() => undefined); await ctx.close(); });

  const approve = (id: string) => ctx.app.inject({ method: 'POST', url: `/api/documents/${id}/decision`, headers: auth(ctx, 'approver'), payload: { decision: 'approved' } });
  const drain = async (id: string, max = 20) => {
    for (let i = 0; i < max; i++) {
      await runWorkerTick(ctx.deps);
      const d = await getDoc(ctx, id);
      if (['DELIVERED', 'DELIVERY_FAILED'].includes(d.document.status)) return d;
      ctx.clock.advance(20_000);
    }
    throw new Error('did not settle');
  };

  it('delivers to a live receiver with a signed ack and a non-simulated receipt', async () => {
    const id = await toAwaitingApproval(ctx);
    await approve(id);
    const d = await drain(id);
    expect(d.document.status).toBe('DELIVERED');
    expect(d.delivery).toMatchObject({ simulated: false, provider: 'http-receiver' });
    const receipt = (await ctx.app.inject({ method: 'GET', url: `/api/documents/${id}/receipt`, headers: auth(ctx, 'sender') })).json();
    expect(receipt.simulated).toBe(false);
    expect(receipt.transport).toBe('http-receiver');
    expect(receipt.notice).toMatch(/not a telephone fax/);
    expect(receipt.notice).not.toMatch(/SIMULATED/);
    expect(verifyAck(SECRET, receipt.ack, { idempotencyKey: (await ctx.db.query('SELECT id FROM deliveries WHERE document_id = $1', [id])).rows[0].id, sha256: receipt.sha256 })).toBe(true);
    expect(store.list().some((x) => x.sha256 === receipt.sha256)).toBe(true);
  });

  it('retries while the receiver is down ("busy line") and delivers exactly one copy once it returns', async () => {
    await rx.close();
    const before = store.list().length;
    const id = await toAwaitingApproval(ctx);
    await approve(id);
    for (let i = 0; i < 2; i++) { await runWorkerTick(ctx.deps); ctx.clock.advance(60_000); }
    let d = await getDoc(ctx, id);
    expect(d.delivery.status).toBe('retry');
    expect(d.delivery.attempts).toBeGreaterThanOrEqual(2);
    expect(d.delivery.lastError).toMatch(/Line busy/);
    expect(store.list().length).toBe(before);
    await start();
    d = await drain(id);
    expect(d.document.status).toBe('DELIVERED');
    expect(store.list().length).toBe(before + 1);
    expect(d.delivery.attemptLog.map((a: any) => a.outcome).slice(0, 2)).toEqual(['transient', 'transient']);
  });

  it('serves a public verification report and detects a different file', async () => {
    const id = await toAwaitingApproval(ctx);
    await approve(id);
    await drain(id);
    const code = (await ctx.app.inject({ method: 'GET', url: `/api/documents/${id}/receipt`, headers: auth(ctx, 'sender') })).json().verifyCode as string;
    const report = await ctx.app.inject({ method: 'GET', url: `/api/verify/${code}` }); // no auth
    expect(report.statusCode).toBe(200);
    expect(Object.keys(report.json())).not.toEqual(expect.arrayContaining(['filename', 'recipientName']));
    expect(JSON.stringify(report.json())).not.toContain('Riverside');
    const post = (data: Buffer) => { const m = multipartBody({}, { name: 'x.bin', data }); return ctx.app.inject({ method: 'POST', url: `/api/verify/${code}`, payload: m.payload, headers: m.headers }); };
    expect((await post(body)).json().match).toBe(true);
    expect((await post(Buffer.from('tampered copy'))).json().match).toBe(false);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/verify/not-a-real-code-0000000000' })).statusCode).toBe(404);
  });

  it('does not expose verification for undelivered documents', async () => {
    const id = await toAwaitingApproval(ctx);
    await approve(id);
    const code = (await ctx.db.query('SELECT verify_code FROM deliveries WHERE document_id = $1', [id])).rows[0].verify_code;
    expect((await ctx.app.inject({ method: 'GET', url: `/api/verify/${code}` })).statusCode).toBe(404);
  });
});
