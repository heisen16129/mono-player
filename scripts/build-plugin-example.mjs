import { build } from 'esbuild';
import { mkdir,copyFile,rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';

const root = fileURLToPath(new URL('../',import.meta.url));
const source = path.join(root,'plugin/examples/config-page');
const output = path.join(root,'.reference/plugin-examples/config-page');
const archives = path.join(root,'.reference/plugin-packages');
const configPath = path.join(source,'tsconfig.json');
const configFile = ts.readConfigFile(configPath,ts.sys.readFile);
if (configFile.error) throw new Error(ts.flattenDiagnosticMessageText(configFile.error.messageText,'\n'));
const config = ts.parseJsonConfigFileContent(configFile.config,ts.sys,source);
const diagnostics = [...config.errors,...ts.getPreEmitDiagnostics(ts.createProgram(config.fileNames,config.options))];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCurrentDirectory:() => root,getCanonicalFileName:file => file,getNewLine:() => '\n'}));
  process.exit(1);
}
await mkdir(output,{recursive:true}); await mkdir(archives,{recursive:true});
await build({entryPoints:[path.join(source,'main.ts')],outfile:path.join(output,'main.js'),bundle:true,format:'iife',platform:'browser',target:'es2022'});
await Promise.all(['manifest.json','index.html','style.css'].map(name => copyFile(path.join(source,name),path.join(output,name))));
const archive = path.join(archives,'example.config-page.mono-plugin');
// This script owns only this generated example archive; the general packer never overwrites.
await rm(archive,{force:true});
const result = spawnSync(process.execPath,[path.join(root,'scripts/pack-plugin.mjs'),output,archive],{stdio:'inherit',windowsHide:true});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`Example package: ${archive}`);
