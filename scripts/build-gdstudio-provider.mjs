import {build} from 'esbuild';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const source=new URL('../plugins/gdstudio-standard/source/',import.meta.url),output=new URL('../plugins/gdstudio-standard/dist/source/',import.meta.url);
await mkdir(output,{recursive:true});
await build({absWorkingDir:fileURLToPath(new URL('../',import.meta.url)),entryPoints:[fileURLToPath(new URL('entry.mjs',source))],outfile:fileURLToPath(new URL('entry.mjs',output)),bundle:true,platform:'node',format:'esm',target:'node24'});
await writeFile(new URL('package.json',output),await readFile(new URL('package.json',source)));
// The native packager generates and checks integrity.json itself.
await rm(new URL('integrity.json',output),{force:true});
console.log(fileURLToPath(output));
