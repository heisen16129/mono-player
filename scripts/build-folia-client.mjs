import { build } from 'esbuild';
import postcss from 'postcss';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'plugins/folia-bravais');
if (process.argv.length !== 4 || !process.argv[3].endsWith('.mono-plugin')) {
  throw Error('Usage: node scripts/build-folia-client.mjs <new-stage> <output.mono-plugin>');
}
const stage = path.resolve(process.argv[2]);
const output = path.resolve(process.argv[3]);
await mkdir(stage);
const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
const { inject } = readPluginPackage(pkg);
const ui = path.join(source, 'ui');
const html = await readFile(path.join(ui, 'index.html'), 'utf8');
const template = html.match(/<body>([\s\S]*?)<script type="module"/)?.[1]?.trim();
if (!template?.startsWith('<main')) throw Error('Missing Folia template');
const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]);
const css = postcss.parse((await Promise.all(styles.map(name => readFile(path.join(ui, name), 'utf8')))).join('\n'));
css.walkRules(rule => {
  if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => selector
    .replace(/(^|[\s>+~(])(?:html|:root)(?=$|[\s.#:>+~,)\[])/g, '$1:host')
    .replace(/(^|[\s>+~(])body(?=$|[\s.#:>+~,)\[])/g, '$1.folia-body'));
});
css.walkDecls(decl => { decl.value = decl.value.replace(/(-?[\d.]+)(vh|vw|dvh|dvw)\b/g, (_, n, unit) => n + (unit.endsWith('h') ? 'cqh' : 'cqw')); });
const stylesheet = ':host{display:block;width:100%;height:100%;container-type:size}.folia-body{position:relative;width:100%;height:100%;overflow:hidden}' + css.toString();
const compiled = await build({
  entryPoints: [path.join(ui, 'main.js')], bundle: true, write: false, format: 'iife',
  globalName: '__wall', platform: 'browser', target: 'es2022',
  define: { innerWidth: 'foliaViewport.width', innerHeight: 'foliaViewport.height' },
});
const wall = [
  'export const template = ' + JSON.stringify(template) + ';',
  'export const stylesheet = ' + JSON.stringify(stylesheet) + ';',
  'export function mountWall(scope, foliaClient, foliaDirectory) {',
  'const { document, window, viewport: foliaViewport, ResizeObserver, IntersectionObserver, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame, cancelAnimationFrame } = scope;',
  compiled.outputFiles[0].text,
  'return __wall;',
  '}',
].join('\n');
const built = await buildTrustedUI(path.join(ui, 'client.ts'), { inject, virtualModules: { './generated-wall.mjs': wall } });
for (const [file, contents] of Object.entries(built.files)) await writeFile(path.join(stage, file), contents);
await writeFile(path.join(stage, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
for (const file of ['package.json', 'LICENSE', 'NOTICE.md', 'README.md', 'icon.webp']) {
  await copyFile(path.join(source, file), path.join(stage, file));
}
const result = spawnSync(process.execPath, [path.join(root, 'scripts/pack-plugin.mjs'), stage, output], { stdio: 'inherit', windowsHide: true });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
