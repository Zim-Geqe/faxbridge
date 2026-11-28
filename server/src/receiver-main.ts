import { resolve } from 'node:path';
import { createReceiver, ReceivedStore } from './receiver.js';

const secret = process.env.RECEIVER_SECRET;
if (!secret) {
  console.error('RECEIVER_SECRET is required (shared with the FaxBridge server).');
  process.exit(1);
}
const store = new ReceivedStore(resolve(process.env.RECEIVER_DIR ?? 'data/received'));
const app = createReceiver({ secret, store, name: process.env.RECEIVER_NAME ?? 'Riverside Radiology receiving station (demo)' });
const port = Number(process.env.RECEIVER_PORT ?? 4000);
await app.listen({ port, host: process.env.RECEIVER_HOST ?? '127.0.0.1' });
console.log(`Receiving station on http://127.0.0.1:${port}`);
