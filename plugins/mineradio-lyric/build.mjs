import { build } from 'vite';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parse } from '@vue/compiler-dom';

const root = new URL('./', import.meta.url);
const upstream = new URL('../../plugin/mineradio-original-lyrics/ui/upstream/public/', root);
const read = (path, base = upstream) => readFile(new URL(path, base), 'utf8');
const loader = await read('js/index-loader.js');
const paths = [...loader.matchAll(/^\s*'([^']+\.js)',?\s*$/gm)].map(match => match[1]);
if (!paths.includes('js/modules/11-main-loop.js')) throw new Error('MineRadio module order is missing');

const html = (await read('index.html')).match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1]
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const handlers = [];
function registerHandlers(node) {
  for (const prop of node.props ?? []) {
    if (prop.type !== 6 || !/^on[a-z]+$/i.test(prop.name) || !prop.value) continue;
    handlers.push({ start: prop.loc.start.offset, end: prop.loc.end.offset, event: prop.name.slice(2), code: prop.value.content });
  }
  if (Array.isArray(node.children)) node.children.forEach(registerHandlers);
}
registerHandlers(parse(html, { parseMode: 'html' }));
let markup = html;
for (const [id, entry] of [...handlers.entries()].reverse()) {
  markup = markup.slice(0, entry.start) + 'data-mr-' + entry.event + '="' + id + '"' + markup.slice(entry.end);
}

const sources = await Promise.all([
  'vendor/three.r128.min.js', 'vendor/music-tempo.min.js', 'vendor/gsap.min.js',
  'js/preload-mode.js', ...paths,
].map(path => read(path)));
const workshopBridgeMount = /iframe\.src = BRIDGE_SRC;[ \t]*\r?\n[ \t]*layer\.appendChild\(iframe\);/g;
const bridgeMountCount = sources.reduce((count, source) => count + [...source.matchAll(workshopBridgeMount)].length, 0);
if (bridgeMountCount !== 1) throw new Error('Sonic Workshop bridge replacement must match exactly once');

const generated = new URL('ui/generated/', root);
await mkdir(generated, { recursive: true });
const workshop = 'vendor/sonic-workshop/';
const workshopHtml = await read(workshop + 'mineradio-bridge.html');
const workshopBridge = workshopHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
const workshopBundle = (await read(workshop + 'assets/index-Z-j1MQ-r.js'))
  .replace('ZO.createRoot(document.getElementById("root")).render(', 'window.__mineRadioWorkshopRoot = ZO.createRoot(root); window.__mineRadioWorkshopRoot.render(');
if (!workshopBundle.includes('__mineRadioWorkshopRoot')) throw new Error('Sonic Workshop mounting point changed');

const bindings = 'function bindMarkup(root, events) {\n' +
  handlers.map(({ event, code }, index) =>
    'root.querySelector(\'[data-mr-' + event + '="' + index + '"]\')?.addEventListener(' + JSON.stringify(event) +
    ', function(event) { if ((function(){' + code + '\n}).call(this) === false) event.preventDefault(); }, {signal: events});'
  ).join('\n') + '\n}\n';
await writeFile(new URL('runtime.js', generated), [
  'export default function startRuntime(options) {',
  'const localStorage = options.storage;',
  'const fetch = options.fetch;',
  'const requestAnimationFrame = options.requestFrame;',
  'let hostLyricOpacity = 1;',
  ...sources.map((source, index) => index < 3
    ? '(function(exports,module,define){' + source.replace('(t=t||self).window=t.window||{}', 't||self') + '\n}).call(window);'
    : source.replace(workshopBridgeMount, 'iframe = options.workshop(layer);')
      .replaceAll('data.textMat.uniforms.uOpacity.value = opacity;', 'data.textMat.uniforms.uOpacity.value = opacity * hostLyricOpacity;')
      .replace('data.contextMat.opacity = opacity * (shelfDetailOpen', 'data.contextMat.opacity = hostLyricOpacity * opacity * (shelfDetailOpen')),
  bindings,
  'bindMarkup(document, options.signal);',
  await read('ui/adapter.js.part', root),
  'return window.__monoMineradioOriginal;',
  '}',
].join('\n;\n'));
await writeFile(new URL('markup.js', generated), 'export default ' + JSON.stringify(markup));
await writeFile(new URL('workshop.js', generated), workshopBridge + '\nexport function mountWorkshop(root) {\n' + workshopBundle + '\n}');
await writeFile(new URL('upstream.css', generated), await read('css/index.css'));
await writeFile(new URL('workshop.css', generated), await read(workshop + 'assets/index-Bhwp8mwk.css'));
await copyFile(new URL('assets/skull-decimation-points.bin', upstream), new URL('skull.bin', generated));

await build({ root: fileURLToPath(root), configFile: false, base: './', build: { target: 'es2022' } });
for (const file of ['LICENSE', 'NOTICE.md', 'UPSTREAM-NOTICE.md', 'THIRD_PARTY_PORTS.md']) {
  await copyFile(new URL(file, root), new URL('dist/' + file, root));
}




const manifest = JSON.parse(await read('manifest.json', root));
const groups = JSON.parse(await read('motion-fields.json', root));
manifest.modules[0].lyricsStyles = await Promise.all(manifest.configSchema.fields.preset.options.slice(0, 9).map(async ({name}, variant) => ({
  id: variant === 0 ? manifest.id : `${manifest.id}.${variant}`,
  name, variant, edgeToEdge: true, storageKey: `motion${variant}`,
  thumbnailWebp: (await readFile(new URL(`thumbnails/${variant}.webp`, root))).toString('base64'),
  fields: [
    ...groups.filter(group => ['lyrics-animation', 'lyrics-glitch', 'base', 'particles'].includes(group.id)
      || variant === 7 && ['sonic-terrain', 'sonic-audio', 'sonic-blocks'].includes(group.id)
      || variant === 8 && group.id === 'sonic-we')
      .flatMap(group => group.fields.map(field => ({
        ...field, group: group.title,
        ...(group.id === 'lyrics-glitch' ? { visibleWhen: { key: 'lyricMotionStyle', equals: 'glitch' } } : {}),
      }))),
    { key: 'lyricDisplayMode', label: '歌词显示', type: 'radio', defaultValue: 'cinema', group: '歌词显示',
      options: ['single', 'dual', 'triple', 'cinema', 'custom'].map((value, index) => ({
        value, label: ['单行', '双行', '三行', '沉浸', '自定'][index],
      })) },
    { key: 'lyricCustomLineCount', label: '显示行数', type: 'range', defaultValue: 10,
      group: '歌词显示', min: 1, max: 10, step: 1,
      visibleWhen: { key: 'lyricDisplayMode', equals: 'custom' } },
  ],
})));
await writeFile(new URL('dist/manifest.json', root), JSON.stringify(manifest));
