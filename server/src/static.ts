import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

/**
 * Serves the built web app (Vite `dist`) with a single-page-app fallback.
 * Unknown /api/* paths and missing files with an extension return 404; everything else gets index.html.
 */
export function registerStatic(app: FastifyInstance, dir: string): void {
  const root = resolve(dir);
  app.setNotFoundHandler(async (req, reply) => {
    const path = req.url.split('?')[0]!;
    if ((req.method !== 'GET' && req.method !== 'HEAD') || path.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });

    let rel: string;
    try {
      rel = decodeURIComponent(path);
    } catch {
      return reply.status(400).send({ error: 'Bad request' });
    }
    if (rel.includes('\0')) return reply.status(400).send({ error: 'Bad request' });

    let file = resolve(join(root, rel));
    let found = false;
    if (file.startsWith(root + sep)) {
      try {
        found = (await stat(file)).isFile();
      } catch {
        found = false;
      }
    }
    if (!found) {
      if (extname(rel)) return reply.status(404).send({ error: 'Not found' });
      file = join(root, 'index.html');
    }

    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      return reply.status(404).send({ error: 'Not found' });
    }
    const immutable = file.startsWith(join(root, 'assets') + sep);
    return reply
      .header('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
      .header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
      .header('x-content-type-options', 'nosniff')
      .header('x-frame-options', 'DENY')
      .header('referrer-policy', 'same-origin')
      .send(body);
  });
}
