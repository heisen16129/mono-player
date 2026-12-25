import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { cp, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import postcss from 'postcss';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const names = ['cover-wall', 'mono-mcp', 'music-dedup', 'stem-separation'];
const name = process.argv[2];
if (process.argv.length !== 3 || !names.includes(name)) {
  throw Error('Usage: node scripts/build-migrated-plugin.mjs <cover-wall|mono-mcp|music-dedup|stem-separation>');
}
const repo = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(repo, 'plugins', name);
const source = path.join(directory, 'source');
const ui = path.join(source, 'ui');
const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
const { inject } = readPluginPackage(pkg);
const html = await readFile(path.join(ui, 'index.html'), 'utf8');
const markup = html.match(/<body>([\s\S]*?)<\/body>/i)?.[1] ?? html.slice(html.indexOf('<main'));
const template = markup.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<\/html>/gi, '').trim();
const styles = [...html.matchAll(/<link\s[^>]*href="([^"]+\.css)"/g)];
const css = postcss.parse((await Promise.all(styles.map(([, file]) => readFile(path.join(ui, file), 'utf8')))).join('\n'));
css.walkRules(rule => {
  if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => selector
    .replace(/(^|[\s>+~(])(?:html|:root)(?=$|[\s.#:>+~,)\[])/g, '$1:host')
    .replace(/(^|[\s>+~(])body(?=$|[\s.#:>+~,)\[])/g, '$1.plugin-page-body'));
});
const stylesheet = css.toString() + '\n:host{display:block}.plugin-page-body{position:relative;height:100%}';
const pythonAssets = name === 'stem-separation' ? Object.fromEntries(await Promise.all(
  Object.entries({ checkEnvironment: 'check_environment.py', downloadWheels: 'download_wheels.py', requirements: 'requirements.txt', jobs: 'jobs.py', worker: 'worker.py' }).map(async ([key, file]) => [key, await readFile(path.join(source, 'backend', file), 'utf8')]),
)) : null;
const built = await buildTrustedUI(path.join(ui, 'client.mjs'), {
  inject,
  virtualModules: {
    './surface-assets.mjs': `export const template = ${JSON.stringify(template)}; export const css = ${JSON.stringify(stylesheet)};`,
    ...(pythonAssets ? { './python-assets.mjs': Object.entries(pythonAssets).map(([key, value]) => `export const ${key} = ${JSON.stringify(value)};`).join('\n') } : {}),
  },
});
const tempRoot = path.resolve(directory);
const stage = await mkdtemp(path.join(tempRoot, 'mono-client-pack-'));
const packed = path.join(directory, `.pack-${randomUUID()}.mono-plugin`);
try {
  for (const entry of await readdir(source)) {
    if (entry !== 'ui' && !(['mono-mcp', 'stem-separation'].includes(name) && ['backend', 'entry.mjs'].includes(entry))) await cp(path.join(source, entry), path.join(stage, entry), { recursive: true });
  }
  if (name === 'mono-mcp') await build({
    entryPoints: [path.join(source, 'entry.mjs')], outfile: path.join(stage,'entry.mjs'),
    bundle: true, platform: 'browser', target: 'es2022', format: 'esm',
  });
  for (const [file, value] of Object.entries(built.files)) await writeFile(path.join(stage, file), value);
  await writeFile(path.join(stage, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
  const output = path.join(directory, `${pkg.name}-${pkg.version}.mono-plugin`);
  const result = spawnSync(process.execPath, [path.join(repo, 'scripts/pack-plugin.mjs'), stage, packed], {
    cwd: repo, stdio: 'inherit', windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status === 0) await rename(packed, output);
  else process.exitCode = result.status ?? 1;
} finally {
  await rm(packed, { force: true });
  if (path.dirname(path.resolve(stage)) === tempRoot && path.basename(stage).startsWith('mono-client-pack-')) {
    await rm(stage, { recursive: true, force: true });
  }
}
