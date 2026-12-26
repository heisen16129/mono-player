import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createServer } from 'vite';
import {buildMonoHost} from './build-mono-host.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const env = { ...process.env, MONO_WEB_ENABLED: '1', MONO_WEB_OPEN: process.env.MONO_WEB_OPEN || '1' };
const frontend=join(root,'src','mono-web');
const configFile = join(frontend, 'vite.config.ts');
await import('./check-plugin-packages.mjs');
const vite = await createServer({ root: frontend, configFile, server: { host: '127.0.0.1', port: 1420, strictPort: true } });
let child;
function interrupt() { child?.kill(); }
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
try {
  await vite.listen();
  const url = 'http://127.0.0.1:1420/';
  const page = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!page.ok || !(await page.text()).includes('/@vite/client')) throw Error('Mono Vite did not serve the development entry at ' + url);
  console.log('Mono Vite ready at ' + url);
  const host=buildMonoHost({debug:true});
  child = spawn(host, ['--headless','--profile','all','--foreground'], {
    cwd: root, env, stdio: 'inherit', windowsHide: true,
  });
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => resolve(code ?? 1));
  });
} finally {
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
  await vite.close();
}
