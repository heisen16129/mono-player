import {build} from 'esbuild';
import {readFile,mkdir,writeFile,rename,copyFile,stat,chmod,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),targets=JSON.parse(await readFile(path.join(root,'src/plugins/node-runtime/resources/runtime.json'),'utf8'));
const triple=process.env.TAURI_ENV_TARGET_TRIPLE;
function targetKey(){
 if(triple){
  const arch=triple.startsWith('aarch64-')?'arm64':triple.startsWith('x86_64-')?'x64':null;
  const platform=triple.includes('windows')?'win':triple.includes('apple-darwin')?'darwin':triple.includes('linux-gnu')?'linux':null;
  if(!arch || !platform)throw Error(`Unsupported Node runtime build target: ${triple}`);
  return `${platform}-${arch}`;
 }
 return `${process.platform==='win32'?'win':process.platform}-${process.arch}`;
}
const args=process.argv.slice(2);if(args.length && (args.length!==2 || args[0]!=='--target'))throw Error('Usage: prepare-plugin-node-runtime.mjs [--target <platform-arch>]');
const key=args[1]??targetKey(),pin=targets[key];if(!pin)throw Error(`Unsupported Node runtime target: ${key}`);
const cache=path.join(root,`.reference/node-runtime/v${pin.version}-${key}`),output=path.join(root,'.reference/plugin-node-runtime',`current-${pin.platform}`);
await mkdir(cache,{recursive:true});await mkdir(output,{recursive:true});const binaryName=pin.platform==='win32'?'node.exe':'node',binary=path.join(cache,binaryName);
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function writeChanged(file,bytes){try{if((await readFile(file)).equals(Buffer.from(bytes)))return;}catch(error){if(error.code!=='ENOENT')throw error;}await writeFile(file,bytes);}
try{await stat(binary);}catch(error){
 if(error.code!=='ENOENT')throw error;
 const response=await fetch(pin.url,{redirect:'error',signal:AbortSignal.timeout(60000)});if(!response.ok || !response.body)throw Error('Cannot download the pinned official Node runtime');
 const chunks=[];let bytes=0;for await(const chunk of response.body){bytes+=chunk.length;if(bytes>128*1024*1024)throw Error('Node runtime exceeds download limit');chunks.push(chunk);}
 const body=Buffer.concat(chunks);if(digest(body)!==(pin.archiveSha256??pin.sha256))throw Error('Official Node runtime checksum mismatch');
 const staging=path.join(cache,`${randomUUID()}.download`);await writeFile(staging,body,{flag:'wx'});
 if(pin.archiveSha256){
  const archive=path.join(cache,'runtime.tar.gz');await rename(staging,archive);
  const member=`node-v${pin.version}-${key}/bin/node`;
  execFileSync('tar',['-xzf',archive,'-C',cache,member],{windowsHide:true});await copyFile(path.join(cache,member),staging);
 }
 if(digest(await readFile(staging))!==pin.sha256)throw Error('Extracted Node runtime checksum mismatch');await rename(staging,binary);
}
if(digest(await readFile(binary))!==pin.sha256)throw Error('Cached Node runtime checksum mismatch');
const license=path.join(root,'src/plugins/node-runtime/resources/LICENSE');if(digest(await readFile(license))!==pin.licenseSha256)throw Error('Pinned Node license checksum mismatch');
await writeChanged(path.join(output,'LICENSE'),await readFile(license));
const packaged=path.join(output,binaryName);await writeChanged(packaged,await readFile(binary));
await rm(path.join(output,binaryName==='node'?'node.exe':'node'),{force:true});
if(process.platform!=='win32'){await chmod(binary,0o755);await chmod(packaged,0o755);}
const host=await build({entryPoints:[path.join(root,'src/plugins/node-runtime/loader/host.ts')],outfile:path.join(output,'host.mjs'),write:false,bundle:true,platform:'node',format:'esm',target:'node24',sourcemap:false});
await writeChanged(path.join(output,'host.mjs'),host.outputFiles[0].contents);
await writeChanged(path.join(output,'runtime.json'),JSON.stringify({...pin,hostSha256:digest(host.outputFiles[0].contents)},null,2)+'\n');
console.log(`Prepared pinned Node ${pin.version} plugin runtime in ${output}`);
