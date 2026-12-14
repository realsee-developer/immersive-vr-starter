import { openProject, requestProject, type ProjectBinding } from '../shared/project-link.ts';
import { requireTeamConfig, type ServerConfig } from './config.ts';
import { StarterError } from './errors.ts';

export function projectPicker(config: ServerConfig) {
  const pending = new Map<string, {binding: ProjectBinding; flow: string; lang: string}>();
  return {
    start(flow: unknown, lang: unknown) {
      requireTeamConfig(config);
      if (typeof flow !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(flow))
        throw new StarterError(400, 'INVALID_FLOW', 'request', 'Open a new project picker.');
      for (const [nonce, item] of pending) {
        if (item.flow === flow || item.binding.expires <= Date.now()) pending.delete(nonce);
      }
      if (pending.size >= 32) throw new StarterError(429, 'TOO_MANY_PICKERS', 'request', 'Finish an open selection first.');
      const binding = requestProject(config, config.dev ? config.vitePort : config.port);
      pending.set(binding.nonce, {binding, flow, lang: lang === 'zh' ? 'zh' : 'en'});
      const portal = config.gateway === 'https://app-gateway.autoenv.realsee.com' ? 'https://developer.preline.realsee.ai' : 'https://developer.realsee.ai';
      return { url: portal + '/agent/projects#' + Buffer.from(JSON.stringify(binding)).toString('base64url') };
    },
    finish(ticket: unknown) {
      const nonce = typeof ticket === 'string' ? ticket.split('.')[0] : undefined;
      const item = nonce && pending.get(nonce);
      if (item && typeof ticket === 'string') {
        try {
          const scene = openProject(config, item.binding, ticket);
          pending.delete(nonce);
          return { ...scene, flow: item.flow, lang: item.lang };
        } catch { /* Never echo the selection or the ticket. */ }
      }
      throw new StarterError(403, 'INVALID_PROJECT', 'selection', 'This project selection is invalid or expired. Open the picker again.');
    },
  };
}
