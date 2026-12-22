import { readPluginPackage } from './read-plugin-package.mjs';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../',import.meta.url));
const output = path.resolve(process.argv[2] ?? path.join(root, 'dist-client-examples'));
for (const name of ['main', 'peer']) {
  const source = path.join(root, 'examples/client-ui', name);
  const staging = path.join(output, name);
  const packageFile = path.join(source, 'package.json');
  const { inject } = readPluginPackage(JSON.parse(await readFile(packageFile, 'utf8')));
  const build = await buildTrustedUI(path.join(source, 'index.ts'), { inject });
  await mkdir(staging, { recursive: true });
  await copyFile(packageFile, path.join(staging, 'package.json'));
  await writeFile(path.join(staging, 'ui-build.json'), JSON.stringify(build.descriptor, null, 2) + '\n');
  for (const [name, contents] of Object.entries(build.files)) await writeFile(path.join(staging, name), contents);
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/pack-plugin.mjs'), staging,
    path.join(output, 'client-' + name + '.mono-plugin')], { stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
