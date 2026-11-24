import {build} from 'esbuild';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
const root = new URL('./', import.meta.url);
const output = new URL('dist/host-js/', root);
await mkdir(output, {recursive: true});
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['plugins/netease-music/entry.mjs'],
  outfile: 'plugins/netease-music/dist/host-js/entry.mjs',
  inject: ['packages/host-js-source/globals.mjs'],
  bundle: true, platform: 'neutral', format: 'esm', target: 'es2020',
});
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
await writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
