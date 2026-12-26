import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPluginPackage } from './read-plugin-package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
function* packages(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', '.git', 'target', 'dist', '.stage'].includes(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* packages(file);
    else if (entry.isFile() && entry.name === 'package.json') yield file;
  }
}
let builtins = 0, external = 0;
for (const dir of ['src/mono-web/src/plugins', 'src/mono-desktop/src', 'src/mono-host/src', 'src/mono-cli', 'plugins']) {
  const builtin = dir !== 'plugins';
  if (dir === 'plugins' && !fs.existsSync(path.join(root, dir))) continue;
  for (const file of packages(path.join(root, dir))) {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!pkg.mono?.plugin) continue;
    if (fs.existsSync(path.join(path.dirname(file), 'manifest.json'))) {
      throw Error('Remove duplicate plugin declaration: ' + path.relative(root, file));
    }
    readPluginPackage(pkg, { builtin });
    if (builtin) builtins++; else external++;
  }
}
console.log('Canonical plugin packages: ' + builtins + ' builtin, ' + external + ' external');
