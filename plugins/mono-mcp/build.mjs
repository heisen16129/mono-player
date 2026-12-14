import { build } from 'esbuild';
import { copyFile, mkdir, rename, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const root = fileURLToPath(new URL('.', import.meta.url));
const output = fileURLToPath(new URL('./dist/source/', import.meta.url));
const manifest = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
await mkdir(output, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ['src/index.ts'], outfile: `${output}/entry.mjs`, bundle: true, platform: 'node', format: 'esm', target: 'node24',
  define: { __MONO_MCP_VERSION__: JSON.stringify(manifest.version) },
  banner: { js: "import {createRequire as __monoCreateRequire} from 'node:module'; const require = __monoCreateRequire(import.meta.url);" } });
await mkdir(`${output}/ui`, { recursive: true });
await build({ absWorkingDir: root, entryPoints: ['ui/main.mjs'], outfile: `${output}/ui/main.mjs`, bundle: true, platform: 'browser', format: 'esm', target: 'es2022' });
for (const name of ['index.html', 'styles.css']) await copyFile(new URL(`./ui/${name}`, import.meta.url), `${output}/ui/${name}`);
await copyFile(new URL('./manifest.json', import.meta.url), `${output}/manifest.json`);
const packagePath = fileURLToPath(new URL(`./org.mono.mcp-${manifest.version}.mono-plugin`, import.meta.url));
const pendingPath = fileURLToPath(new URL(`./build-${randomUUID()}.mono-plugin`, import.meta.url));
const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/pack-plugin.mjs', import.meta.url)), output,
  pendingPath], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

await rename(pendingPath, packagePath);
