import { mkdir, copyFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';

const source = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(source, '../..');
const stage = path.join(source, 'dist');
const manifest = JSON.parse(await readFile(path.join(source, 'manifest.json'), 'utf8'));
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(source, manifest.id + '-' + manifest.version + '.mono-plugin');
await mkdir(path.join(stage, 'ui/upstream'), { recursive: true });
for (const file of ['manifest.json', 'README.md', 'NOTICE.md', 'LICENSE', 'ui/index.html', 'ui/style.css', 'ui/album-wall.css', 'ui/song-actions.css', 'ui/artist-poster.css', 'ui/folia-home.css', 'ui/folia-transport.css', 'ui/lattice-player.css', 'ui/source-search.css', 'ui/seam-axis.css', 'ui/upstream/search.css', 'ui/upstream/wall.css', 'ui/upstream/bravais.css', 'ui/upstream/bravaisCollection.css', 'ui/upstream/bravaisHome.css', 'ui/upstream/bravaisSeamLooks.css', 'ui/upstream/bravaisTileKinds.css', 'ui/upstream/bravaisPoster.css', 'ui/upstream/bravaisAlbumPoster.css']) {
  await copyFile(path.join(source, file), path.join(stage, file));
}
await build({ entryPoints: [path.join(source, 'ui/main.js')], outfile: path.join(stage, 'ui/main.js'),
  bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'chrome105' });
const nativePacker = process.env.MONO_PLUGIN_PACKER;
const packed = spawnSync(nativePacker || process.execPath,
  nativePacker ? [stage, output] : [path.join(repo, 'scripts/pack-plugin.mjs'), stage, output],
  { cwd: repo, stdio: 'inherit', windowsHide: true });
if (packed.error) throw packed.error;
process.exitCode = packed.status ?? 1;
