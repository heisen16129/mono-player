import { readPluginPackage } from './read-plugin-package.mjs';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const repo = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(repo, 'plugins/cover-wall');
const { manifest } = readPluginPackage(JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')));
const output = process.argv[2] ? path.resolve(process.argv[2])
  : path.join(source, manifest.id + '-' + manifest.version + '.mono-plugin');
const tempRoot = path.resolve(tmpdir());
const stage = mkdtempSync(path.join(tempRoot, 'mono-cover-wall-'));
try {
  mkdirSync(path.join(stage, 'ui'));
  for (const file of ['package.json', 'README.md', 'ui/index.html', 'ui/wall.css']) {
    copyFileSync(path.join(source, file), path.join(stage, file));
  }
  await build({ entryPoints: [path.join(source, 'ui/wall.js')], outfile: path.join(stage, 'ui/wall.js'),
    bundle: true, minify: true, target: 'chrome105', platform: 'browser', format: 'esm' });
  const packed = spawnSync(process.execPath, [path.join(repo, 'scripts/pack-plugin.mjs'), stage, output],
    { cwd: repo, stdio: 'inherit', windowsHide: true });
  if (packed.error) throw packed.error;
  if (packed.status !== 0) process.exitCode = packed.status ?? 1;
} finally {
  if (path.dirname(path.resolve(stage)) === tempRoot && path.basename(stage).startsWith('mono-cover-wall-')) {
    rmSync(stage, { recursive: true, force: true });
  }
}
