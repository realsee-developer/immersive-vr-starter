// Server-only protocol shared by the local starter and the Developer portal.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface ProjectBinding {
  nonce: string;
  expires: number;
  port: number;
  team: string;
  app: string;
  proof: string;
}

interface Credential { teamSource: string; appKey: string; appSecret: string }

export function fingerprint(nonce: string, value: string) {
  return createHash('sha256').update(JSON.stringify([nonce, value])).digest('base64url');
}

function derive(secret: string, purpose: string, request: Omit<ProjectBinding, 'proof'>) {
  const {nonce, expires, port, team, app} = request;
  return createHmac('sha256', secret).update(JSON.stringify(['realsee-project-v1', purpose, nonce, expires, port, team, app])).digest();
}

export function requestProject(config: Credential, port: number): ProjectBinding {
  const nonce = randomBytes(24).toString('base64url');
  const request = { nonce, expires: Date.now() + 600_000, port,
    team: fingerprint(nonce, config.teamSource), app: fingerprint(nonce, config.appKey) };
  return { ...request, proof: derive(config.appSecret, 'request', request).toString('base64url') };
}

export function matchesProjectRequest(config: Credential, request: ProjectBinding) {
  const expected = derive(config.appSecret, 'request', request);
  const actual = Buffer.from(request.proof, 'base64url');
  return request.expires > Date.now() && request.team === fingerprint(request.nonce, config.teamSource)
    && request.app === fingerprint(request.nonce, config.appKey)
    && actual.length === expected.length && timingSafeEqual(expected, actual);
}

export function sealProject(secret: string, request: ProjectBinding, scene: {resourceCode: string; name: string}) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(secret, 'selection', request), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(scene)), cipher.final()]);
  return request.nonce + '.' + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

export function openProject(config: Credential, request: ProjectBinding, ticket: string) {
  if (!matchesProjectRequest(config, request) || !ticket.startsWith(request.nonce + '.')) throw new Error('Invalid request');
  const data = Buffer.from(ticket.slice(request.nonce.length + 1), 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', derive(config.appSecret, 'selection', request), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  const scene = JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString());
  if (!scene || typeof scene.name !== 'string' || !scene.name || typeof scene.resourceCode !== 'string' || !scene.resourceCode) throw new Error('Invalid selection');
  return { name: scene.name as string, resourceCode: scene.resourceCode as string };
}
