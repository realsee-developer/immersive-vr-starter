import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import cases from './src/cases.json';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = process.env.PORT || env.PORT || '4101';
  const webPort = Number(process.env.VITE_PORT || env.VITE_PORT || '5173');
  let framework = 'react';
  let selectedCase: string | undefined;
  try {
    const settings = JSON.parse(readFileSync('.starter.json', 'utf8'));
    framework = settings.framework;
    selectedCase = settings.case;
  }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (!['react', 'vue', 'typescript'].includes(framework)) throw new Error('Run npm run setup to select react, vue, or typescript.');
  if (selectedCase !== undefined && !Object.hasOwn(cases, selectedCase)) throw new Error('Unknown case. Run npm run setup with a supported --case.');
  const spec = cases[selectedCase as keyof typeof cases];
  const root = resolve('extensions/spatia');
  const workspace = spec && 'slug' in spec ? resolve(root, 'showcases', spec.slug) : undefined;
  // Vite scans the starter and the showcase together. Resolve JSX and the
  // renderer from the selected workspace so both use one React instance.
  const caseRequire = workspace && createRequire(resolve(workspace, 'package.json'));
  const caseReact: Record<string, string> = caseRequire ? {
    react: dirname(caseRequire.resolve('react/package.json')),
    'react-dom': dirname(caseRequire.resolve('react-dom/package.json')),
  } : {};
  return {
    publicDir: workspace ? resolve(workspace, 'public') : 'public',
    define: { 'import.meta.env.STARTER_CASE': JSON.stringify(selectedCase ?? ''), 'import.meta.env.STARTER_TITLE': JSON.stringify(spec?.title ?? '') },
    plugins: [...(spec || framework === 'react' ? [react()] : []), ...(framework === 'vue' ? [vue()] : [])],
    resolve: { alias: {
      ...caseReact,
      '@case-client': spec ? resolve(root, 'src/lib/showcase-client.ts') : resolve('src/api.ts'),
      '@case-entry': spec ? resolve(workspace ?? process.cwd(), spec.entry) : resolve('src/api.ts'),
      '@tour-entry': resolve(`src/frameworks/${framework}/main.${framework === 'react' ? 'tsx' : 'ts'}`) } },
    server: { host: '127.0.0.1', port: webPort, strictPort: true, proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true } } },
    build: { outDir: 'dist/client', chunkSizeWarningLimit: 2500 },
  };
});
