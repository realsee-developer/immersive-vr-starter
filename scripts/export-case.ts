import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { readConfig } from '../server/config.ts';
import { createGateway } from '../server/gateway.ts';
import { downloadResult, exportDirectory, exportsByCase, planExport, submitOnce, type ExportCase } from './resource-download.ts';

async function main() {
  const { values: { flow, submit, resume, python } } = parseArgs({ options: {
    flow: { type: 'string' }, submit: { type: 'boolean' }, resume: { type: 'boolean' },
    python: { type: 'string', default: process.platform === 'win32' ? 'python' : 'python3' },
  }});
  if (!flow || !/^[a-zA-Z0-9_-]{1,64}$/.test(flow) || (submit && resume)) throw new Error('Use --flow ID with either --submit or --resume.');
  const id = JSON.parse(await readFile('.starter.json','utf8')).case as ExportCase;
  if (!Object.hasOwn(exportsByCase, id)) throw new Error('This case does not use a download task.');
  const config = readConfig();
  const gateway = createGateway(config);
  const response = await fetch(`http://127.0.0.1:${config.port}/api/team/confirmed-scene?flow=${flow}`, {
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  const envelope = await response.json() as {data?: {resourceCode: string; name: string}};
  if (!response.ok || !envelope.data?.resourceCode) throw new Error('Confirm the scene in the local picker first.');
  const { resourceCode, name } = envelope.data;
  const output = exportDirectory(config, resourceCode, id);
  if (existsSync(resolve(output, 'preview'))) {
    if (id === 'point-cloud' && existsSync(resolve(output, 'preview/scan.e57'))) {
      console.log('Reuse Open local E57 with this file to regenerate colours without another export:', resolve(output, 'preview/scan.e57'));
    }
    console.log('Existing export ready. Use the local preview:', output);
    return;
  }
  if (!resume) {
    const plan = await planExport(gateway, resourceCode, id);
    console.log(JSON.stringify({scene:name, ...plan.request.params[0], viewpoints:plan.indexes.length, capturePoints:plan.count}));
    if (!submit) {
      if (existsSync(resolve(output, 'task.json'))) {
        console.log('An export receipt already exists. Use --resume, not --submit.');
        return;
      }
      console.log('Preview only. This export can consume download quota. Get explicit approval before --submit.');
      return;
    }
    // Check local processing tools before spending download quota.
    execFileSync(python, ['-c', id === 'point-cloud' ? 'import numpy, scipy, pye57, PIL' : id === 'defurnish' ? 'import numpy, PIL' : 'import zipfile'], {stdio:'ignore'});
    console.log('Submitting one task. Never resubmit after a timeout or an uncertain outcome.');
    await submitOnce(gateway, plan, output);
    console.log('Submitted. To continue after interruption use --resume with this same flow.');
  }
  const bytes = await downloadResult(gateway, output);
  console.log('Downloaded', bytes, 'bytes. Building the local preview.');
  execFileSync(python, ['-B', resolve('scripts/build-export.py'), output], {stdio:'inherit'});
  console.log('Private output:', output);
}
main().catch((error: unknown) => {
  const e = error as NodeJS.ErrnoException;
  // Do not expose signed URLs, HTTP payloads or configuration values.
  const message = e.code === 'EEXIST' ? 'Task already reserved. Use --resume. Do not submit again.'
    : e.code === 'ENOENT' ? 'Check the selected case, Python installation and task receipt.'
    : e.message?.startsWith('Download API HTTP ') ? e.message
    : e.message && !e.message.includes('://') && !e.message.includes('Command failed') ? e.message
    : 'Check the local dependencies and task status. Do not resubmit.';
  console.error(message);
  process.exitCode = 1;
});
