import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const root = fileURLToPath(new URL('../plugins/whale-startup/', import.meta.url));
const packageJSON = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const { inject } = readPluginPackage(packageJSON);
const dataURL = async file => 'data:image/webp;base64,' + (await readFile(join(root, 'assets', file))).toString('base64');
const built = await buildTrustedUI(join(root, 'ui', 'entry.ts'), {
  inject, virtualModules: { './animation-assets.mjs':
    'export const opening = ' + JSON.stringify(await dataURL('boot-open.webp')) +
    '; export const ending = ' + JSON.stringify(await dataURL('boot-end.webp')) + ';' },
});
const stage = join(root, '.stage');
await mkdir(stage, { recursive: true });
for (const [name, body] of Object.entries(built.files)) await writeFile(join(stage, name), body);
await writeFile(join(stage, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
await copyFile(join(root, 'package.json'), join(stage, 'package.json'));
for (const file of ['startup-preview.webp', 'whale-frame.webp', 'whale-loop.webp', 'whale-wallpaper.mp4',
  'ASSET-CREDITS.txt', 'LICENSE', 'LICENSE-SCAN-BSD-3-Clause.txt', 'LICENSE-WHALE-CC-BY-NC-SA-4.0.txt'])
  await copyFile(join(root, 'assets', file), join(stage, file));
const output = join(root, packageJSON.name + '-' + packageJSON.version + '.mono-plugin');
const packed = spawnSync(process.execPath, [fileURLToPath(new URL('./pack-plugin.mjs', import.meta.url)), stage, output], { stdio: 'inherit', windowsHide: true });
if (packed.error) throw packed.error;
process.exitCode = packed.status ?? 1;
