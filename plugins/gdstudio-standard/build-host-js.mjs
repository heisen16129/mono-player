import {build} from 'esbuild';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
const root = new URL('./', import.meta.url);
const dir = new URL('dist/host-js/', root);
await mkdir(dir, {recursive:true});
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['plugins/gdstudio-standard/host-entry.mjs'],
  outfile: 'plugins/gdstudio-standard/dist/host-js/entry.mjs',
  inject: ['packages/host-js-source/globals.mjs'],
  alias: {'node:crypto':'./packages/host-js-source/globals.mjs'},
  bundle:true, platform:'neutral', format:'esm', target:'es2020',
});
const manifest = JSON.parse(await readFile(new URL('manifest.json',root),'utf8'));
await writeFile(new URL('manifest.json',dir), JSON.stringify(manifest,null,2)+'\n');
