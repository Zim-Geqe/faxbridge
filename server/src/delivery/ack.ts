


import { createHmac, timingSafeEqual } from 'node:crypto';

export interface Ack {
  receiptId: string;
  idempotencyKey: string;
  sha256: string;
  receivedAt: string;
  signature: string;
}

const payload = (a: Omit<Ack, 'signature'>) => `${a.receiptId}|${a.idempotencyKey}|${a.sha256}|${a.receivedAt}`;

export function signAck(secret: string, a: Omit<Ack, 'signature'>): Ack {
  return { ...a, signature: createHmac('sha256', secret).update(payload(a)).digest('hex') };
}

/** True only if the signature is valid and the ack is for the expected key and hash. */
export function verifyAck(secret: string, a: any, expected: { idempotencyKey: string; sha256: string }): a is Ack {
  if (!a || typeof a !== 'object') return false;
  const fields = ['receiptId', 'idempotencyKey', 'sha256', 'receivedAt', 'signature'] as const;
  if (!fields.every((f) => typeof a[f] === 'string')) return false;
  if (a.idempotencyKey !== expected.idempotencyKey || a.sha256 !== expected.sha256) return false;
  const want = Buffer.from(signAck(secret, a).signature, 'hex');
  const got = Buffer.from(a.signature, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}
