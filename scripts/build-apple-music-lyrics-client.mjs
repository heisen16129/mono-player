import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';
import { patchWordColors } from '../plugins/apple-music-lyrics/amllWordColors.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'plugins/apple-music-lyrics');
const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
const [stageArg, outputArg] = process.argv.slice(2);
if (outputArg && !outputArg.endsWith('.mono-plugin')) throw Error('Expected a .mono-plugin output');
const stage = path.resolve(stageArg ?? path.join(source, 'dist/stage'));
const output = path.resolve(outputArg ?? path.join(source, pkg.mono.plugin.id + '-' + pkg.version + '.mono-plugin'));
await mkdir(stage, { recursive: !stageArg });
const { inject } = readPluginPackage(pkg);
const nodePath = [path.join(source,'node_modules'),path.join(root,'node_modules')]
  .find(directory => existsSync(path.join(directory,'@applemusic-like-lyrics/core/dist/amll-core.mjs')));
if (!nodePath) throw Error('Install pinned AMLL 0.5.0 for the Apple Music lyrics plugin');
const amll = path.join(nodePath,'@applemusic-like-lyrics/core');
if (JSON.parse(await readFile(path.join(amll,'package.json'),'utf8')).version !== '0.5.0') throw Error('Expected AMLL 0.5.0');
const dist = path.join(amll,'dist');
const css = postcss.parse(await readFile(path.join(dist,'style.css'),'utf8'));
css.walkRules(rule => {
  if (rule.parent?.type === 'atrule' && /keyframes$/i.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => '.mono-amll-host ' + selector);
});
const built = await buildTrustedUI(path.join(source,'ui/entry.ts'), {
  inject, nodePaths:[nodePath], extraStyles:[css.toString()],
  virtualModules:{'./amll-runtime.mjs':{contents:patchWordColors(await readFile(path.join(dist,'amll-core.mjs'),'utf8')),resolveDir:dist}},
});
for (const [name,body] of Object.entries(built.files)) await writeFile(path.join(stage,name),body);
await writeFile(path.join(stage,'ui-build.json'),JSON.stringify(built.descriptor,null,2)+'\n');
for (const name of ['package.json','AMLL-LICENSE.txt','README.md']) await copyFile(path.join(source,name),path.join(stage,name));
const result=spawnSync(process.execPath,[path.join(root,'scripts/pack-plugin.mjs'),stage,output],{stdio:'inherit',windowsHide:true});
if(result.error)throw result.error;
process.exit(result.status??1);
