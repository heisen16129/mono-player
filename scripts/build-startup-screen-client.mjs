import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import postcss from 'postcss';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const plugin = path.join(root, 'plugins/startup-screen');
const pkg = JSON.parse(await readFile(path.join(plugin, 'package.json'), 'utf8'));
const { inject } = readPluginPackage(pkg);
const [, , stagePath = path.join(plugin, '.stage'), outputPath = path.join(plugin, pkg.name + '-' + pkg.version + '.mono-plugin')] = process.argv;
if (![2, 4].includes(process.argv.length) || !outputPath.endsWith('.mono-plugin')) {
  throw new Error('Usage: node scripts/build-startup-screen-client.mjs [<new-stage> <output.mono-plugin>]');
}
const stage = path.resolve(stagePath);
const css = postcss.parse(await readFile(path.join(plugin, 'startup.css'), 'utf8'));
css.walkRules(rule => {
  if (rule.selector === 'html, body') rule.selector = '.mono-startup-animation-surface';
});
css.walkDecls(decl => {
  if (decl.prop === 'position' && decl.value === 'fixed') decl.value = 'absolute';
  decl.value = decl.value.replace(/(-?[\d.]+)(vw|vh|vmin|vmax)\b/g, (_, value, unit) =>
    value + ({ vw: 'cqw', vh: 'cqh', vmin: 'cqmin', vmax: 'cqmax' })[unit]);
});
const stylesheet = ':host{display:block;position:relative;width:100%;height:100%;container-type:size;overflow:hidden}'
  + '.mono-startup-animation-surface{position:absolute;inset:0;overflow:hidden;outline:none}' + css.toString();

let original = await readFile(path.join(plugin, 'splash.js'), 'utf8');
const start = original.indexOf('  function injectSelf() {');
const end = original.indexOf('  if (window.__DSH_STARTUP_SKIP__ === true)', start);
if (start < 0 || end < 0) throw new Error('Upstream replay entry changed; verify the scoped adapter');
original = original.slice(0, start) + '  const injectSelf = noop;\n' + original.slice(end);
const animation = [
  'export const stylesheet = ' + JSON.stringify(stylesheet) + ';',
  'export function playAnimation(scope) {',
  'const { window, document, fetch, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame } = scope;',
  original,
  '}',
].join('\n');
const { files, descriptor } = await buildTrustedUI(path.join(plugin, 'client.ts'), { inject, virtualModules: { './compiled-animation.mjs': animation } });
await mkdir(stage);
for (const [file, content] of Object.entries(files)) await writeFile(path.join(stage, file), content);
await writeFile(path.join(stage, 'ui-build.json'), JSON.stringify(descriptor, null, 2) + '\n');
for (const file of ['package.json', 'LICENSE', 'README.md', 'startup-preview.webp']) await copyFile(path.join(plugin, file), path.join(stage, file));
const pack = spawnSync(process.execPath, [path.join(root, 'scripts/pack-plugin.mjs'), stage, path.resolve(outputPath)], { stdio: 'inherit', windowsHide: true });
if (pack.error) throw pack.error;
process.exitCode = pack.status ?? 1;
