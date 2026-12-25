import { build as bundleBackend } from 'esbuild';
import postcss from 'postcss';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const stage = path.resolve(process.argv[2] ?? '');
const output = path.resolve(process.argv[3] ?? '');
const source = path.join(root, 'plugins', 'miot');
if (process.argv.length !== 4 || !output.endsWith('.mono-plugin')) {
  throw Error('Usage: node scripts/build-miot-client.mjs <empty-staging-directory> <output.mono-plugin>');
}
await mkdir(stage, { recursive: false });
await bundleBackend({
  absWorkingDir: source,
  entryPoints: ['backend/quickjs/entry.mjs'],
  outfile: path.join(stage, 'entry.mjs'),
  format: 'esm', bundle: true,
  nodePaths: [path.join(source, 'node_modules')],
  platform: 'browser', target: 'es2022',
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const packageFile = path.join(source, 'package.json');
const packageJson = JSON.parse(await readFile(packageFile, 'utf8'));
const { inject } = readPluginPackage(packageJson);
const built = await buildTrustedUI(path.join(source, 'ui/client.ts'), { inject });
const scope = '.mono-client-miot';
const cssRoot = postcss.parse(
  (await readFile(path.join(source, 'ui/style.css'), 'utf8')) + '\n' +
  (await readFile(path.join(source, 'ui/mono-theme.css'), 'utf8')),
);
const fonts = new Map();
for (const name of ['material-icons-player.otf', 'miot-ui-icons.otf']) {
  fonts.set(name, (await readFile(path.join(source,'ui/assets/fonts',name))).toString('base64'));
}
cssRoot.walkDecls(decl => {
  for (const [file, data] of fonts) decl.value = decl.value.replace('url(\'./assets/fonts/' + file + '\')','url(data:font/otf;base64,' + data + ')');
});
cssRoot.walkRules(rule => {
  if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => {
    const replaced = selector.replace(/(^|[\s>+~])(?:html|body|:root|#app)(?=$|[\s.#:>+~[])/g, '$1' + scope);
    return replaced.includes(scope) ? replaced.replaceAll(scope + ' ' + scope, scope) : scope + ' ' + replaced;
  });
});
const css = cssRoot.toString() + '\n' + (built.files['ui.css'] ?? '') +
  '\n.mono-client-miot{position:relative;height:100%;min-height:0;overflow:auto;transform:translateZ(0);isolation:isolate}\n' +
  '.mono-miot-player-action{display:inline-grid;place-items:center;border:0;background:none;color:inherit;cursor:pointer}\n';
built.files['ui.css'] = css;
built.descriptor.styles = ['ui.css'];
built.descriptor.files['ui.css'] = hash(css);
for (const [file, bytes] of Object.entries(built.files)) await writeFile(path.join(stage,file),bytes);
await writeFile(path.join(stage,'ui-build.json'),JSON.stringify(built.descriptor,null,2)+'\n');
const service = packageJson.mono.plugin.modules.find(module => module.id === 'service');
await copyFile(path.join(source, service.remoteContract), path.join(stage, service.remoteContract));
await copyFile(packageFile, path.join(stage, 'package.json'));
for (const file of ['LICENSE','NOTICE','README.md']) await copyFile(path.join(source,file),path.join(stage,file));
await cp(path.join(source,'licenses'),path.join(stage,'licenses'),{recursive:true});
const result=spawnSync(process.execPath,[path.join(root,'scripts/pack-plugin.mjs'),stage,output],{stdio:'inherit',windowsHide:true});
if(result.error)throw result.error;
process.exit(result.status??1);
