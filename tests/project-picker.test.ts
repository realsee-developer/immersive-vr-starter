import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../server/config.ts';
import { projectPicker } from '../server/project-picker.ts';
import { matchesProjectRequest, sealProject, type ProjectBinding } from '../shared/project-link.ts';

const config = readConfig({ REALSEE_TEAM_SOURCE: 'fixture-team', REALSEE_APP_KEY: 'fixture-key',
  REALSEE_APP_SECRET: 'fixture-secret', REALSEE_STARTER_DEV: '1', VITE_PORT: '5233' });
const scene = {resourceCode: 'fixture-project', name: 'Showroom'};
function read(url: string): ProjectBinding {
  assert.equal(new URL(url).origin, 'https://developer.realsee.ai');
  assert.equal(new URL(url).pathname, '/agent/projects');
  const data = Buffer.from(new URL(url).hash.slice(1), 'base64url').toString();
  for (const value of [config.appKey, config.teamSource, config.appSecret]) assert.equal(data.includes(value), false);
  return JSON.parse(data);
}

test('only a configured starter can start a project handoff and only one tab can redeem it', () => {
  assert.throws(() => projectPicker(readConfig({})).start('local', 'en'), /TEAM_NOT_CONFIGURED/);
  const picker = projectPicker(config);
  const binding = read(picker.start('first','zh').url);
  assert.equal(binding.port, 5233);
  for (const key of ['appKey','appSecret','teamSource']) assert.equal(matchesProjectRequest({...config,[key]:'another'},binding),false);
  assert.equal(matchesProjectRequest(config, {...binding,port:5234}),false);
  const ticket = sealProject(config.appSecret, binding, scene);
  assert.throws(() => projectPicker(config).finish(ticket), /INVALID_PROJECT/);
  assert.throws(() => picker.finish(sealProject('other',binding,scene)), /INVALID_PROJECT/);
  assert.deepEqual(picker.finish(ticket),{ ...scene,flow:'first',lang:'zh' });
  assert.throws(() => picker.finish(ticket), /INVALID_PROJECT/);
});

test('a new request for the same flow revokes the old one without taking over another flow', () => {
  const picker = projectPicker(config);
  const ticket = (flow: string) => sealProject(config.appSecret,read(picker.start(flow,'en').url),scene);
  const old = ticket('one'), other = ticket('two'), current = ticket('one');
  assert.throws(() => picker.finish(old), /INVALID_PROJECT/);
  assert.equal(picker.finish(other).flow,'two');
  assert.equal(picker.finish(current).flow,'one');
});
