import { spawnSync } from 'node:child_process';
import { copyFileSync,mkdirSync,existsSync,statSync,readFileSync } from 'node:fs';
import path from 'node:path';import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));const crate=path.join(root,'src','mono-host');
function run(file,args,capture=false){const result=spawnSync(file,args,{cwd:root,stdio:capture?'pipe':'inherit',encoding:'utf8',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)throw Error(`${file} failed: ${result.stderr||result.status}`);return result.stdout;}
function copyHostExecutable(source,destination){
 // A running Host may keep its executable open on Windows. If unchanged,
 // reuse it instead of overwriting; never kill or replace a running host.
 if(existsSync(destination) && statSync(source).size===statSync(destination).size &&
    readFileSync(source).equals(readFileSync(destination))) return;
 try {copyFileSync(source,destination);}
 catch(error) {
  if(['EBUSY','EPERM','EACCES'].includes(error.code))
   throw Error(`Mono Host executable is locked: ${destination}. Close Mono (including its existing background Host), then retry.`,{cause:error});
  throw error;
 }
}
export function buildMonoHost({debug=false,target,sidecar=false}={}){
 const triple=target||run('rustc',['-vV'],true).match(/^host: (.+)$/m)?.[1]?.trim();
 if(!triple||!/^[a-zA-Z0-9_]+-pc-windows-(?:msvc|gnu|gnullvm)$/.test(triple))throw Error('Unsupported Mono host target: '+triple);
 const mode=debug?'debug':'release';run('cargo',['build','--offline','--locked','--manifest-path',path.join(crate,'Cargo.toml'),'--bin','mono-host',...(debug?[]:['--release']),...(target?['--target',target]:[])]);
 const exe=path.join(crate,'target',...(target?[triple]:[]),mode,'mono-host.exe');const desktop=path.join(root,'src','mono-desktop');const out=path.join(desktop,'target',...(target?[triple]:[]),mode);mkdirSync(out,{recursive:true});copyHostExecutable(exe,path.join(out,'mono-host.exe'));
 if(sidecar){const dir=path.join(desktop,'binaries');mkdirSync(dir,{recursive:true});copyHostExecutable(exe,path.join(dir,`mono-host-${triple}.exe`));}
 console.log('Mono Host: '+path.join(out,'mono-host.exe'));return path.join(out,'mono-host.exe');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const args=process.argv.slice(2);const target=args.includes('--target')?args[args.indexOf('--target')+1]:undefined;buildMonoHost({debug:args.includes('--debug'),target,sidecar:args.includes('--sidecar')});}
