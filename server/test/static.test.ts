import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerStatic } from '../src/static.js';

let tmp: string;
let app: ReturnType<typeof Fastify>;

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'fb-static-'));
  const site = join(tmp, 'site');
  mkdirSync(join(site, 'assets'), { recursive: true });
  writeFileSync(join(site, 'index.html'), '<!doctype html><title>FaxBridge</title>');
  writeFileSync(join(site, 'assets', 'a.js'), 'console.log(1)');
  writeFileSync(join(tmp, 'secret.txt'), 'TOP-SECRET');
  app = Fastify();
  registerStatic(app, site);
  await app.ready();
});
afterAll(async () => {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('static web serving', () => {
  it('serves index.html at / and as SPA fallback for client routes', async () => {
    for (const url of ['/', '/verify/abc123', '/documents/xyz']) {
      const r = await app.inject({ url });
      expect(r.statusCode).toBe(200);
      expect(r.body).toContain('FaxBridge');
      expect(r.headers['cache-control']).toBe('no-cache');
    }
  });
  it('serves hashed assets with long-lived caching and correct type', async () => {
    const r = await app.inject({ url: '/assets/a.js' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toMatch(/javascript/);
    expect(r.headers['cache-control']).toContain('immutable');
  });
  it('never serves files outside the web root', async () => {
    for (const url of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/assets/..%2f..%2fsecret.txt']) {
      const r = await app.inject({ url });
      expect(r.body).not.toContain('TOP-SECRET');
    }
    expect((await app.inject({ url: '/..%2fsecret.txt' })).statusCode).not.toBe(200);
  });
  it('returns JSON 404 for unknown API paths, 404 for missing assets, and rejects non-GET', async () => {
    const api = await app.inject({ url: '/api/nope' });
    expect(api.statusCode).toBe(404);
    expect(api.json()).toEqual({ error: 'Not found' });
    expect((await app.inject({ url: '/missing.js' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/anything' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/%00' })).statusCode).toBe(400);
  });
});
