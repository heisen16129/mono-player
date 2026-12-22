import postcss from 'postcss';
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const choices = ['fanlyrics', 'amll-background', 'mineradio-lyric', 'ui-language-ja'];
const name = process.argv[2]?.replace(/-client$/, '');
if (process.argv.length !== 3 || !choices.includes(name)) throw Error('Usage: node scripts/build-lyrics-client.mjs <' + choices.join('|') + '>');
const repo = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(repo, 'plugins', name);
const ui = path.join(source, 'ui');
const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
const { inject } = readPluginPackage(pkg);
const virtualModules = {};
const extraStyles = [];
const nodePaths = [];

if (name === 'fanlyrics') {
  virtualModules['./stage-markup.mjs'] = 'export default ' + JSON.stringify(await readFile(path.join(ui, 'stage.html'), 'utf8'));
  extraStyles.push(await readFile(path.join(ui, 'styles.css'), 'utf8'));
}
if (name === 'amll-background') {
  nodePaths.push(path.join(repo, 'plugins/amll-background/node_modules'));
  extraStyles.push(await readFile(path.join(ui, 'style.css'), 'utf8'));
}
if (name === 'mineradio-lyric') {
  const dir = path.join(ui, 'generated');
  const [upstream, workshop, stage] = await Promise.all([
    readFile(path.join(dir, 'upstream.css'), 'utf8'), readFile(path.join(dir, 'workshop.css'), 'utf8'),
    readFile(path.join(ui, 'stage.css'), 'utf8'),
  ]);
  const runtimeSource = await readFile(path.join(dir, 'runtime.js'), 'utf8');
  const originalGroup = runtimeSource.match(/^function fxConsoleMakeGroup\(page, tabMeta, groupMeta\) \{[\s\S]*?^\}/m)?.[0];
  if (!originalGroup) throw Error('Original MineRadio console group builder is missing');
  const safeGroup = originalGroup
    .replace("var groupId = 'fx-console-' +", "var groupId = prefix + '-fx-console-' +")
    .replace("    if (typeof repositionFxFloatingPanels === 'function') repositionFxFloatingPanels();", '')
    .replace("  fxConsoleGroups[tabMeta.key + ':' + groupMeta.key] = fold;", '')
    .replace('function fxConsoleMakeGroup(page, tabMeta, groupMeta)', 'export function makeMotionGroup(page, tabMeta, groupMeta, prefix)');
  if (safeGroup.includes('fxConsoleGroups') || safeGroup.includes('repositionFxFloatingPanels') || !safeGroup.includes('prefix +')) {
    throw Error('MineRadio console group adapter must remain local to the embedded panel');
  }
  const groups = {};
  for (const key of ['motion', 'base', 'particles', 'sonic-terrain', 'sonic-audio', 'sonic-blocks', 'sonic-we', 'display']) {
    const match = runtimeSource.match(new RegExp("\\{ key: '" + key + "', title: '([^']+)', hint: '([^']+)'(, open: true)?"));
    if (!match) throw Error('Original MineRadio console group metadata missing: ' + key);
    groups[match[1]] = { key, title: match[1], hint: match[2], open: key === 'motion' || Boolean(match[3]) };
  }
  const reset = runtimeSource.match(/btn\.innerHTML = '(<svg[^\n]+?<\/svg>)';\r?\n  btn\.addEventListener\('click', function \(e\) \{\r?\n    e\.preventDefault\(\);\r?\n    e\.stopPropagation\(\);\r?\n    resetFxSliderValue/)?.[1];
  if (!reset) throw Error('Original MineRadio single-value reset icon is missing');
  virtualModules['./original-motion.mjs'] = safeGroup + '\nexport const groups = ' + JSON.stringify(groups) + ';\nexport const resetIcon = ' + JSON.stringify(reset) + ';';
  const workshopMetadata = runtimeSource.match(/^var SONIC_WORKSHOP_THEMES = \{[\s\S]*?^\};\s*var SONIC_WORKSHOP_COLOR_CONTROLS = \[[\s\S]*?^\];/m)?.[0];
  const workshopFunctions = ['rgbToHsl', 'sonicHexRgb', 'sonicWorkshopThemeForColor'].map(name =>
    runtimeSource.match(new RegExp('^function ' + name + '\\([^\\n]*\\) \\{[\\s\\S]*?^\\}', 'm'))?.[0]);
  if (!workshopMetadata || workshopFunctions.some(source => !source)) throw Error('MineRadio WE color controls missing');
  virtualModules['./original-motion.mjs'] += '\n' + workshopMetadata + '\n' + workshopFunctions.join('\n') +
    "\nfunction normalizeHexColor(value, fallback) { return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback; }" +
    "\nexport { SONIC_WORKSHOP_THEMES, SONIC_WORKSHOP_COLOR_CONTROLS, sonicWorkshopThemeForColor };";
  const originalCss = postcss.parse(upstream);
  const embeddedCss = postcss.root();
  originalCss.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    if (rule.selectors.includes(':root')) {
      const materials = rule.nodes.filter(node => node.type === 'decl' && /^--saved-(panel|button)-glass-shadow$/.test(node.prop));
      if (materials.length) embeddedCss.append(postcss.rule({ selector: '.mr-motion-controls', nodes: materials.map(node => node.clone()) }));
    }
    const selectors = rule.selectors.filter(selector =>
      /^(?:#fx-panel )?\.fx-(?:fold(?:-head|-title|-body)?|console-group(?:-body)?|slider|toggle(?:-grid)?|reset-one|mini-btn)(?=$|[\s.:>\[])|^(?:#fx-panel )?\.(?:lyric-color-(?:row|picker)|fx-color-row-label|sonic-workshop-theme-seg)(?=$|[\s.:>\[])/.test(selector));
    if (!selectors.length) return;
    embeddedCss.append(rule.clone({ selectors: selectors.map(selector => '.mr-motion-controls ' + selector.replace(/^#fx-panel /, '')) }));
  });
  extraStyles.push(embeddedCss.toString());
  const stageCss = postcss.parse(upstream + workshop + stage);
  stageCss.walkAtRules('media', rule => {
    if (!/^(?:\s*\((?:min|max)-(?:width|height):\s*\d+(?:\.\d+)?px\)\s*(?:,|and|$))+$/.test(rule.params)) return;
    rule.name = 'container';
    rule.params = rule.params.replace(/,/g, ' or ');
  });
  stageCss.walkRules(rule => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    rule.selectors = rule.selectors.map(selector => selector
      .replace(/(^|[\s>+~(])(?:html|:root)(?=$|[\s.#:>+~,)\[])/g, '$1.mr-stage-page')
      .replace(/(^|[\s>+~(])body(?=$|[\s.#:>+~,)\[])/g, '$1.mr-stage-body'));
  });
  stageCss.walkDecls(declaration => {
    declaration.value = declaration.value.replace(/url\([^)]*\)|(-?(?:\d+\.)?\d+)(vh|vw|vmin|vmax)\b/g, (match, value, unit) =>
      unit ? value + { vh: 'cqh', vw: 'cqw', vmin: 'cqmin', vmax: 'cqmax' }[unit] : match);
  });
  const compiled = await build({
    entryPoints: [path.join(ui, 'stage.mjs')], bundle: true, write: false, format: 'esm', target: 'es2022',
    platform: 'browser', minify: true, loader: { '.bin': 'binary' },
    plugins: [{ name: 'mineradio-stage-styles', setup(builder) {
      builder.onResolve({ filter: /^\.\/stage-styles\.mjs$/ }, () => ({ path: 'stage-styles', namespace: 'mineradio' }));
      builder.onLoad({ filter: /.*/, namespace: 'mineradio' }, () => ({
        contents: 'export default ' + JSON.stringify(stageCss.toString()),
      }));
    } }],
  });
  virtualModules['./stage.mjs'] = compiled.outputFiles[0].text;
}

const stageRoot = path.resolve(source);
const stage = await mkdtemp(path.join(stageRoot, 'mono-lyrics-pack-'));
const packed = path.join(source, `.pack-${randomUUID()}.mono-plugin`);
try {
  const files = (await readdir(source)).filter(file =>
    ['package.json', 'README.md', 'LICENSE', 'NOTICE.md', 'UPSTREAM-NOTICE.md', 'THIRD_PARTY_PORTS.md'].includes(file));
  for (const file of files) await copyFile(path.join(source, file), path.join(stage, file));
  if (name !== 'ui-language-ja') {
    const built = await buildTrustedUI(path.join(ui, 'client.mjs'), { inject, virtualModules, extraStyles, nodePaths });
    for (const [file, contents] of Object.entries(built.files)) await writeFile(path.join(stage, file), contents);
    await writeFile(path.join(stage, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
  }
  const result = spawnSync(process.execPath, [path.join(repo, 'scripts/pack-plugin.mjs'), stage, packed], {
    cwd: repo, stdio: 'inherit', windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status === 0) await rename(packed, path.join(source, `${pkg.name}-${pkg.version}.mono-plugin`));
  else process.exitCode = result.status ?? 1;
} finally {
  await rm(packed, { force: true });
  if (path.dirname(path.resolve(stage)) === stageRoot && path.basename(stage).startsWith('mono-lyrics-pack-')) {
    await rm(stage, { recursive: true, force: true });
  }
}
