import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { StarterError } from './errors.ts';

const convert = promisify(execFile);
let busy = false;

// The caller has already enforced the local Host and Origin policy.
export async function localE57(request: IncomingMessage, response: ServerResponse) {
  const size = Number(request.headers['content-length']);
  if (!request.headers.origin || request.headers['content-type'] !== 'application/vnd.astm.e57' ||
      !Number.isSafeInteger(size) || size < 48 || size > 4 * 1024 ** 3) {
    throw new StarterError(400, 'INVALID_SCAN', 'request', 'Use a local E57 up to 4 GiB. For larger scans use the local Python converter.');
  }
  const settings = await readFile('.starter.json', 'utf8').catch(() => '{}');
  if (JSON.parse(settings).case !== 'point-cloud') throw new StarterError(404, 'NO_SCAN_VIEWER', 'request', 'Select the point-cloud case.');
  if (busy) throw new StarterError(409, 'SCAN_BUSY', 'request', 'Another scan is being converted.');
  busy = true;
  const abort = new AbortController();
  response.once('close', () => abort.abort());
  let dir: string | undefined;
  try {
    dir = await mkdtemp(resolve(tmpdir(), 'realsee-e57-'));
    const input = resolve(dir, 'scan.e57');
    const output = resolve(dir, 'cloud.json');
    await pipeline(request, createWriteStream(input, { flags: 'wx', mode: 0o600 }), {signal:abort.signal});
    const file = await open(input, 'r');
    try {
      const {buffer} = await file.read(Buffer.alloc(8), 0, 8, 0);
      if (buffer.toString() !== 'ASTM-E57') throw new Error('Invalid scan signature');
    } finally { await file.close(); }
    const python = process.env.REALSEE_E57_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const env = Object.fromEntries(['PATH', 'HOME', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR'].map(key => [key, process.env[key]]));
    await convert(python, ['-B', resolve('scripts/convert-e57.py'), input, output],
      { env, timeout: 900_000, signal: abort.signal, windowsHide: true });
    response.writeHead(200, {
      'content-type': 'application/json', 'content-length': (await stat(output)).size,
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    });
    await pipeline(createReadStream(output), response);
  } catch {
    if (!response.destroyed && !response.headersSent) throw new StarterError(422, 'SCAN_FAILED', 'request', 'Check the E57 and the local Python environment.');
    response.destroy();
  } finally {
    busy = false;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
