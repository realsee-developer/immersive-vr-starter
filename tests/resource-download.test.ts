import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { readConfig } from '../server/config.ts';
import { createGateway } from '../server/gateway.ts';
import { downloadResult, planExport, submitOnce } from '../scripts/resource-download.ts';

const config = readConfig({REALSEE_APP_KEY:'fixture', REALSEE_APP_SECRET:'test-only', REALSEE_TEAM_SOURCE:'local'});
const resource = 'scene-one';
const taskId = 'test-task';
const signed = 'https://download.example.test/data.zip?temporary=fixture';
const response = (data: unknown) => Response.json({code:0, data});

test('exports use the selected VR, one artifact per call and explicitly request all panorama indexes', async () => {
  const work = async () => ({resource_code:resource, device_type:4, observers:[{},{}], panorama:{list:[{index:0},{index:7}]}});
  const gateway = {work, downloadTask:async () => { throw new Error('No submission in preview'); }};
  for (const [id, expected] of [
    ['defurnish', {task_type:'panorama', param:{all_indexes:true}}],
    ['blender', {task_type:'model',param:{target_format:'glb'}}],
    ['point-cloud', {task_type:'point_cloud', param:{target_format:'e57'}}],
  ] as const) {
    const plan = await planExport(gateway, resource, id);
    assert.deepEqual(plan.request, {resource_code:resource,operation_type:'vr_package',params:[expected]});
    assert.deepEqual(plan.indexes,[0,7]);
  }
  await assert.rejects(planExport(gateway, 'different-scene', 'blender'), /mismatch/);
  await assert.rejects(planExport({...gateway,work:async()=>({...await work(),device_type:7})}, resource, 'point-cloud'), /Galois/);
});

test('paid submit is never replayed, polling resumes by ID, and the artifact host gets no gateway credentials', async t => {
  const dir = await mkdtemp(resolve(tmpdir(),'spatia-download-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  let submits = 0, polls = 0;
  const gateway = createGateway(config, {fetch: async (input, init) => {
    const req = new Request(input,init);
    const url = new URL(req.url);
    assert.equal(url.origin,config.gateway);
    if (url.pathname === '/auth/access_token') return response({access_token:'local-test-token',expire_at:Math.ceil(Date.now()/1000)+600});
    assert.equal(req.headers.get('authorization'),'local-test-token');
    if (url.pathname === '/open/v3/vr/info') return response({resource_code:resource, observers:[{}]});
    assert.equal(req.redirect,'error');
    if (url.pathname === '/open/v1/download/submit') {
      submits++;
      assert.equal(req.method,'POST');
      assert.deepEqual(await req.json(),{resource_code:resource,operation_type:'vr_package',params:[{task_type:'model',param:{target_format:'glb'}}]});
      return response({resource_code:resource,task_id:taskId});
    }
    assert.equal(url.pathname,'/open/v1/download/task');
    assert.equal(url.searchParams.get('task_id'),taskId);
    return response({task_id:taskId,status:polls++ ? 1 : 0,url:signed,file_size:0});
  }});
  const plan = await planExport(gateway,resource,'blender');
  await submitOnce(gateway,plan,dir);
  await assert.rejects(submitOnce(gateway,plan,dir),{code:'EEXIST'});
  const bytes = await downloadResult(gateway,dir,async (url, init)=>{
    assert.equal(String(url),signed);
    assert.equal(init?.headers,undefined);
    assert.equal(init?.redirect,'error');
    return new Response('fixture');
  }, async () => {});
  assert.equal(bytes,7);
  assert.equal(await downloadResult(gateway,dir),7);
  assert.equal(submits,1);
  assert.equal(polls,2);
  assert.equal((await readFile(resolve(dir,'task.json'),'utf8')).includes('temporary'),false);
});

test('unknown submission, quota rejection, failed and expired tasks never trigger a replacement', async t => {
  const dir = await mkdtemp(resolve(tmpdir(),'spatia-reserve-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const gateway = {work: async () => ({resource_code:resource,observers:[{}]}),
    downloadTask: async () => { throw new Error('timeout'); }};
  const plan = await planExport(gateway,resource,'blender');
  await assert.rejects(submitOnce(gateway,plan,dir),/timeout/);
  await assert.rejects(submitOnce(gateway,plan,dir),{code:'EEXIST'});
  await assert.rejects(downloadResult(gateway,dir),/unknown/);
  const rejected = createGateway(config, {fetch:async input => String(input).includes('access_token')
    ? response({access_token:'fixture',expire_at:Math.ceil(Date.now()/1000)+600})
    : Response.json({code:-1,business_code:'23020'}) });
  await assert.rejects(rejected.downloadTask(plan.request), /23020/);
  const second = resolve(dir,'known');
  await submitOnce({...gateway,downloadTask:async()=>({task_id:taskId,resource_code:resource})},plan,second);
  for (const status of [2,3]) {
    await assert.rejects(downloadResult({...gateway,downloadTask:async request=>{
      assert.deepEqual(request,{task_id:taskId});
      return {task_id:taskId,status};
    }},second), status===2?/failed/:/expired/);
  }
});
