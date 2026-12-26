import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const crate = path.join(root, 'src', 'mono-cli');
function command(name, args, {capture=false}={}) {
  const result = spawnSync(name,args,{cwd:root,windowsHide:true,encoding:'utf8',stdio:capture?'pipe':'inherit'});
  if(result.error) throw result.error;
  if(result.status!==0) throw Error(`${name} failed: ${result.stderr||result.status}`);
  return result.stdout;
}
export function buildMonoCli({ debug=false, target, sidecar=false }={}) {
  if(process.platform !== 'win32') throw Error('Mono CLI currently supports Windows.');
  const triple=target||command('rustc',['-vV'],{capture:true}).match(/^host: (.+)$/m)?.[1]?.trim();
  if(!triple || !/^[a-zA-Z0-9_]+-pc-windows-(?:msvc|gnu|gnullvm)$/.test(triple)) throw Error('Unsupported CLI build target: '+triple);
  const mode=debug?'debug':'release';
  command('cargo',['build','--offline','--locked','--manifest-path',path.join(crate,'Cargo.toml'),
    ...(debug?[]:['--release']),...(target?['--target',target]:[])]);
  const exe=path.join(crate,'target',...(target?[triple]:[]),mode,'mono-cli.exe');
  const mainTarget=path.join(root,'src','mono-desktop','target',...(target?[triple]:[]),mode);
  mkdirSync(mainTarget,{recursive:true});
  copyFileSync(exe,path.join(mainTarget,'mono-cli.exe'));
  if(sidecar){
    const directory=path.join(root,'src','mono-desktop','binaries');
    mkdirSync(directory,{recursive:true});
    copyFileSync(exe,path.join(directory,'mono-cli-'+triple+'.exe'));
  }
  console.log('Mono CLI: '+path.join(mainTarget,'mono-cli.exe'));
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);let debug=false,target,sidecar=false;
  while(args.length){
    const arg=args.shift();
    if(arg==='--debug')debug=true;
    else if(arg==='--target'&&args.length)target=args.shift();
    else if(arg==='--sidecar')sidecar=true;
    else throw Error('Usage: npm run cli:build -- [--debug] [--target TRIPLE] [--sidecar]');
  }
  buildMonoCli({debug,target,sidecar});
}
