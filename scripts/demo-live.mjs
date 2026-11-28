// Live end-to-end demo of the fax handshake, resurrected. Real HTTP delivery, no simulation.
//
//   1. start the server with DELIVERY_PROVIDER=http-receiver (receiver NOT running = "busy line")
//   2. node scripts/demo-live.mjs [apiBase]
//
// The script uploads a synthetic referral, approves it, watches the delivery retry against the
// dead line, then starts the receiving station itself, waits for the signed acknowledgement and
// verifies the receipt publicly (matching file, then a tampered file).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';

const api = (process.argv[2] ?? 'http://127.0.0.1:3000') + '/api';
const secret = process.env.RECEIVER_SECRET ?? 'demo-secret';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const login = async (email) => (await (await fetch(api + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo1234' }) })).json()).token;
const call = async (t, path, init = {}) => {
  const r = await fetch(api + path, { ...init, headers: { ...(t ? { authorization: 'Bearer ' + t } : {}), ...(init.json ? { 'content-type': 'application/json' } : {}) }, body: init.json ? JSON.stringify(init.json) : init.body });
  return { s: r.status, j: await r.json().catch(() => ({})) };
};
const until = async (fn, ms, step = 700) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } };

const sender = await login('sender@demo.test'), approver = await login('approver@demo.test');
const me = (await call(sender, '/me')).j;
check('server uses real HTTP delivery (not simulated)', me.provider?.simulated === false, `provider=${me.provider?.name}`);

const sample = readFileSync('samples/referral-letter.pdf');
const fd = new FormData();
fd.append('recipientName', 'Lakeside Cardiology'); fd.append('recipientAddress', 'receiving station'); fd.append('requiresApproval', 'true');
fd.append('approverId', (await call(sender, '/approvers')).j.approvers[0].id);
fd.append('file', new Blob([sample]), 'referral-letter.pdf');
const id = (await call(sender, '/documents', { method: 'POST', body: fd })).j.id;
const doc = () => call(sender, '/documents/' + id).then((r) => r.j);

const review = await until(async () => { const d = await doc(); return d.document?.status === 'NEEDS_REVIEW' ? d : null; }, 15000);
check('PDF text extracted, document in review', !!review, JSON.stringify(review?.extraction?.fields.find((f) => f.key === 'reference')?.value));
await call(sender, `/documents/${id}/fields`, { method: 'PATCH', json: { fields: review.extraction.fields.filter((f) => f.flagged).map((f) => ({ key: f.key, confirm: true })) } });
check('submitted for approval', (await call(sender, `/documents/${id}/submit`, { method: 'POST' })).j.status === 'AWAITING_APPROVAL');
check('approved', (await call(approver, `/documents/${id}/decision`, { method: 'POST', json: { decision: 'approved' } })).j.status === 'QUEUED');

const busy = await until(async () => { const d = await doc(); return d.delivery?.status === 'retry' ? d : null; }, 20000);
check('receiving station down: delivery is retrying, not lost', !!busy, busy ? `"${busy.delivery.lastError}" attempts=${busy.delivery.attempts}` : '');

console.log('...starting the receiving station (the line answers)');
const rx = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/src/receiver-main.ts'], { env: { ...process.env, RECEIVER_SECRET: secret, RECEIVER_DIR: 'data/received-demo' }, stdio: 'ignore' });
try {
  const done = await until(async () => { const d = await doc(); return d.document.status === 'DELIVERED' ? d : null; }, 90000, 1000);
  check('delivered after the line answered', !!done, done ? `attempts=${done.delivery.attemptLog.map((a) => a.outcome).join(',')}` : '');
  const receipt = (await call(sender, `/documents/${id}/receipt`)).j;
  check('receipt is real (not simulated) and carries a signed acknowledgement', receipt.simulated === false && !!receipt.ack?.signature, receipt.transport);
  check('audit chain and file hash verify', (await call(sender, `/documents/${id}/audit/verify`, { method: 'POST' })).j.ok === true);
  const verify = async (buf) => { const f = new FormData(); f.append('file', new Blob([buf]), 'check.bin'); return (await call(null, '/verify/' + receipt.verifyCode, { method: 'POST', body: f })).j; };
  check('public verification (no login): original file matches', (await verify(sample)).match === true);
  const tampered = Buffer.from(sample); tampered[tampered.length - 20] ^= 0xff;
  check('public verification: tampered copy is rejected', (await verify(tampered)).match === false);
  console.log(`\nVerify link: /verify/${receipt.verifyCode}`);
} finally {
  rx.kill();
}
process.exit(failed ? 1 : 0);
