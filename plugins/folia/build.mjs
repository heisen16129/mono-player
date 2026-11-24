import { mkdir, copyFile, cp, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';

const directory = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(directory, 'dist');
await mkdir(output, { recursive: true });
await cp(path.join(directory, 'ui'), output, { recursive: true });
await build({ entryPoints: [path.join(directory, 'ui/main.js')], outfile: path.join(output, 'main.js'), bundle: true, format: 'esm', platform: 'browser', target: 'es2022' });
for (const file of ['manifest.json', 'LICENSE', 'NOTICE.md']) {
  await copyFile(path.join(directory, file), path.join(output, file));
}
const manifest = JSON.parse(await readFile(path.join(output, 'manifest.json'), 'utf8'));
if (manifest.apiVersion !== 2) throw new Error('Expected API 2 manifest');
console.log(`Folia visual preview: ${output}`);
