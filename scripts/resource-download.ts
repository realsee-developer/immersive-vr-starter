import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { createGateway } from '../server/gateway.ts';
import type { ServerConfig } from '../server/config.ts';

export const exportsByCase = {
  defurnish: { task_type: 'panorama', param: { all_indexes: true } },
  'point-cloud': { task_type: 'point_cloud', param: { target_format: 'e57' } },
  blender: { task_type: 'model', param: { target_format: 'glb' } },
} as const;
export type ExportCase = keyof typeof exportsByCase;
type Gateway = Pick<ReturnType<typeof createGateway>, 'work' | 'downloadTask'>;

export function exportDirectory(config: ServerConfig, resource: string, id: ExportCase) {
  const key = createHash('sha256').update(JSON.stringify([config.gateway, config.teamSource, config.appKey, resource])).digest('hex');
  return resolve(homedir(), '.realsee', 'spatia', key, id);
}

export async function planExport(gateway: Gateway, resource: string, id: ExportCase) {
  if (!Object.hasOwn(exportsByCase, id)) throw new Error('Unsupported case.');
  const work = await gateway.work(resource);
  if (work.resource_code !== resource || !Array.isArray(work.observers)) throw new Error('Scene mismatch.');
  if (id === 'point-cloud' && Number(work.device_type) !== 4) throw new Error('E57 requires a Galois capture.');
  const panorama = work.panorama as {list?: {index: number}[]} | undefined;
  const indexes = panorama?.list?.map(point => point.index) ?? [];
  if (id === 'defurnish' && (!indexes.length || !indexes.every(index => Number.isInteger(index) && index >= 0))) {
    throw new Error('Full panorama inventory unavailable.');
  }
  return {
    request: { resource_code: resource, operation_type: 'vr_package' as const, params: [exportsByCase[id]] },
    indexes, count: work.observers.length,
  };
}

export async function submitOnce(gateway: Gateway, plan: Awaited<ReturnType<typeof planExport>>, directory: string) {
  await mkdir(directory, {recursive:true, mode:0o700});
  const receipt = resolve(directory, 'task.json');
  // Reserve before the network call. A crash or timeout must never create a second charge.
  const info = { artifact: plan.request.params[0]!.task_type, indexes: plan.indexes };
  await writeFile(receipt, JSON.stringify({...info, state:'submission-unknown'}), {flag:'wx', mode:0o600});
  const result = await gateway.downloadTask(plan.request).catch(async (error: unknown) => {
    const rejected = error instanceof Error && /^Download API HTTP 200, code (23020|6003[0-4])$/.exec(error.message);
    if (rejected) {
      await writeFile(receipt, JSON.stringify({...info, state:'rejected', code:rejected[1]}), {mode:0o600});
    }
    throw error;
  });
  if (result.resource_code !== plan.request.resource_code || typeof result.task_id !== 'string' || !result.task_id) {
    throw new Error('Unverified submission. Do not repeat it.');
  }
  await writeFile(receipt + '.tmp', JSON.stringify({...info, taskId:result.task_id}), {flag:'wx', mode:0o600});
  await rename(receipt + '.tmp', receipt);
}

export async function downloadResult(gateway: Gateway, directory: string, transport = fetch, sleep = delay) {
  const { taskId, state, code } = JSON.parse(await readFile(resolve(directory, 'task.json'), 'utf8'));
  if (state === 'rejected') throw new Error('Download request rejected, code ' + Number(code) + '. No task to resume.');
  if (!taskId || typeof taskId !== 'string') throw new Error('Submission outcome unknown. Check with the provider before any new submission.');
  const file = resolve(directory, 'artifact.zip');
  const existing = await stat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (existing?.size) return existing.size;
  for (;;) {
    const data = await gateway.downloadTask({task_id:taskId});
    if (data.task_id !== taskId) throw new Error('Unexpected task ID.');
    if (data.status === 0) { await sleep(8000); continue; }
    if (data.status === 2) throw new Error('Export failed. No new task was submitted.');
    if (data.status === 3) throw new Error('Export expired. A new task requires separate approval.');
    if (data.status !== 1 || typeof data.url !== 'string') throw new Error('Invalid export response.');
    const url = new URL(data.url);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid download address.');
    const result = await transport(url, {redirect:'error', signal:AbortSignal.timeout(3600_000)});
    if (!result.ok || !result.body) throw new Error('Artifact download failed. Resume the same task.');
    const part = file + '.part';
    await pipeline(result.body, createWriteStream(part, {mode:0o600}));
    const {size} = await stat(part);
    if (!size || (Number(data.file_size) > 0 && size !== Number(data.file_size))) throw new Error('Incomplete download. Resume the same task.');
    await rename(part, file);
    return size;
  }
}
