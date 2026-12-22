import { build } from 'vite';
import { transform } from 'esbuild';
import { createHash } from 'node:crypto';
import postcss from 'postcss';
import { createRequire } from 'node:module';
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrustedUI } from './build-trusted-ui.mjs';
import { readPluginPackage } from './read-plugin-package.mjs';

const mono = fileURLToPath(new URL('../', import.meta.url));
const root = join(mono, 'plugins/folia-lyrics');
const upstream = resolve(process.env.FOLIA_SOURCE ?? join(mono, '.reference/folia/upstream'));
const src = join(upstream, 'src');
const dependencies = resolve(process.env.FOLIA_DEPS ?? join(mono, 'plugins/folia-lyrics'));
const depsRequire = createRequire(join(dependencies, 'package.json'));
const tailwind = depsRequire('@tailwindcss/postcss');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const [, , stagePath = join(root, '.stage'), outputPath = join(root, pkg.name + '-' + pkg.version + '.mono-plugin')] = process.argv;
if (![2, 4].includes(process.argv.length) || !outputPath.endsWith('.mono-plugin')) {
  throw Error('Usage: node scripts/build-folia-lyrics-client.mjs [<new-stage> <output.mono-plugin>]');
}
const stage = resolve(stagePath);
const output = resolve(outputPath);
const { inject } = readPluginPackage(pkg);

const result = await build({
  root, configFile: false, base: './',
  build: { write: false, cssCodeSplit: false, assetsInlineLimit: Infinity, minify: 'esbuild',
    lib: { entry: join(root, 'stage.tsx'), name: 'FoliaLyricsStage', formats: ['iife'] },
    rollupOptions: { output: { inlineDynamicImports: true } } },
  esbuild: { jsx: 'automatic' },
  define: {
    localStorage: 'foliaStorage',
    'window.localStorage': 'foliaStorage',
    __APP_VERSION__: JSON.stringify('Mono'),
  },
  resolve: { alias: { '@folia': src, '@': src,
    '@mono-drum-separation': join(root, 'separateDrums.ts'),
    '@folia-model-manifest': join(upstream, 'shared/modelManifest.json') } },
  css: { postcss: { plugins: [tailwind({ base: src })] } },
  worker: { format: 'es', plugins: () => [upstreamDependencies()] },
  plugins: [upstreamDependencies()],
});
const artifacts = (Array.isArray(result) ? result : [result]).flatMap(build => build.output);
const js = artifacts.find(item => item.type === 'chunk' && item.isEntry);
const packedCSS = artifacts.find(item => item.fileName.endsWith('.css'));
if (!js || !packedCSS) throw Error('Folia renderer JS/CSS not found');
const css = postcss.parse(String(packedCSS.source) + await readFile(join(root, 'stage.css'), 'utf8'));
css.walkRules(rule => {
  if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
  rule.selectors = rule.selectors.map(selector => selector
    .replace(/(^|[\s>+~(])(?:html|:root)(?=$|[\s.#:>+~,)\[])/g, '$1:host')
    .replace(/(^|[\s>+~(])body(?=$|[\s.#:>+~,)\[])/g, '$1.folia-lyrics-stage')
    .replace(/#app\b/g, '.folia-lyrics-stage'));
});
// The iframe registered Tailwind custom properties at document level. Chromium
// ignores @property in a shadow stylesheet, leaving unused transform axes unset.
// Use each registration's initial value only where a utility supplies no fallback.
const utilityDefaults = new Map();
css.walkAtRules('property', rule => {
  if (!rule.params.startsWith('--tw-')) return;
  rule.walkDecls('initial-value', declaration => utilityDefaults.set(rule.params, declaration.value));
});
css.walkDecls(decl => {
  decl.value = decl.value.replace(/var\((--tw-[\w-]+)\)/g, (whole, name) =>
    utilityDefaults.has(name) ? 'var(' + name + ', ' + utilityDefaults.get(name) + ')' : whole);
});
css.walkDecls(decl => { decl.value = decl.value.replace(/(-?[\d.]+)(vh|vw|dvh|dvw|svh|svw|lvh|lvw)\b/g, (_, n, unit) => n + (unit.endsWith('h') ? 'cqh' : 'cqw')); });
const thumbnails = Object.fromEntries(await Promise.all(JSON.parse(await readFile(join(root, 'styles.json'), 'utf8'))
  .filter(style => style.hasDefaultBackground || style.hasThumbnail).map(async ({ mode }) =>
    [mode, 'data:image/jpeg;base64,' + (await readFile(join(root, 'background-thumbnails', mode + '.jpg'))).toString('base64')])));
// Bundled textures and decorative artwork are CSS data properties; the JS dependency
// graph stays in one factory. Both resources are hashed and admitted by Mono.
const images = new Map();
const stageCode = js.code.replace(/(["'])(data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]{8192,})\1/g, (_match, _quote, data) => {
  if (!images.has(data)) images.set(data, images.size);
  // Keep an expression boundary after minified keywords, e.g. return("data:...").
  return '(foliaImage(' + images.get(data) + '))';
});
const imageCSS = ':root{' + [...images].map(([data, index]) => '--mono-folia-lyrics-asset-' + index + ':' + JSON.stringify(data) + ';').join('') + '}';
const stageModule = [
  'export const thumbnails = ' + JSON.stringify(thumbnails) + ';',
  'export const stylesheet = ' + JSON.stringify(':host{display:block;width:100%;height:100%;container-type:size;isolation:isolate}.folia-lyrics-stage{position:relative;width:100%;height:100%;overflow:hidden}' + css.toString()) + ';',
  'let stage;',
  'export function stageRuntime() {',
  'if (stage) return stage;',
  'const values = new Map(); const foliaStorage = { getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,String(value)), removeItem: key => values.delete(key) };',
  'const assetStyle = getComputedStyle(document.documentElement);',
  'const foliaImage = index => assetStyle.getPropertyValue("--mono-folia-lyrics-asset-" + index).trim().slice(1,-1);',
  stageCode,
  'return stage = FoliaLyricsStage;',
  '}',
].join('\n');
const built = await buildTrustedUI(join(root, 'client.ts'), { inject, virtualModules: { './generated-stage.mjs': stageModule } });
// buildTrustedUI validates the AST before producing a factory. Keep the
// distributable factory below the native archive's 16 MiB per-file cap.
const minified = await transform(built.files['ui.mjs'], { minify: true, target: 'es2022', format: 'esm' });
built.files['ui.mjs'] = minified.code;
built.descriptor.files['ui.mjs'] = createHash('sha256').update(minified.code).digest('hex');
built.files['ui.css'] = (built.files['ui.css'] ?? '') + imageCSS;
built.descriptor.styles = ['ui.css'];
built.descriptor.files['ui.css'] = createHash('sha256').update(built.files['ui.css']).digest('hex');
if (Buffer.byteLength(minified.code) > 16 * 1024 * 1024) throw Error('Folia factory exceeds the 16 MiB per-file limit: ' + Buffer.byteLength(minified.code));
if (Buffer.byteLength(built.files['ui.css']) > 16 * 1024 * 1024) throw Error('Folia textures exceed the 16 MiB per-file limit');
await mkdir(stage, { recursive: process.argv.length === 2 });
for (const [file, contents] of Object.entries(built.files)) await writeFile(join(stage, file), contents);
await writeFile(join(stage, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
const { dependencies: _buildDeps, ...packaged } = pkg;
await writeFile(join(stage, 'package.json'), JSON.stringify(packaged, null, 2) + '\n');
for (const file of ['LICENSE', 'NOTICE.md', 'README.md', 'icon.webp']) await copyFile(join(root, file), join(stage, file));
const pack = spawnSync(process.execPath, [join(mono, 'scripts/pack-plugin.mjs'), stage, output], { stdio: 'inherit', windowsHide: true });
if (pack.error) throw pack.error;
process.exitCode = pack.status ?? 1;

function upstreamDependencies() {
  return {
    name: 'folia-plugin-dependencies',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id === 'three' || id.startsWith('three/examples/jsm/')) return join(dependencies, 'node_modules/three', id === 'three' ? 'build/three.module.js' : id.slice(6)).replaceAll('\\', '/');
      if (id === 'music-metadata') return join(dependencies, 'node_modules/music-metadata/lib/core.js').replaceAll('\\', '/');
      if (id === 'react-dom/server') id = 'react-dom/server.browser';
      if (id === 'lucide-react/dynamicIconImports') return '\0folia-custom-icons';
      if (id === '@mono-folia-timed-words') return '\0folio-timed-words';
      if (id === './neteaseRaw' && importer?.endsWith('/neteaseProvider.ts')) return '\0folia-unused-raw';
      if (id.endsWith('/mods/folium/registries/stageLayers')) return '\0folia-stage-layers';
      if (id === 'virtual:folia-locale-zh-TW') return join(src, 'i18n/locales/zh-CN.ts');
      if (id.startsWith('virtual:icu-folia-')) return '\0' + id;
      if (!importer || ![upstream, root].some(directory => importer.replaceAll('\\', '/').startsWith(directory.replaceAll('\\', '/') + '/')) || !/^[\w@][^:]*$/.test(id)) return;
      return await this.resolve(id, join(dependencies, 'main.tsx').replaceAll('\\', '/'), { skipSelf: true }) ?? depsRequire.resolve(id).replaceAll('\\', '/');
    },
    async load(id) {
      if (id === '\0folio-timed-words') {
        // Keep the original line-only word timing without bundling another lyric parser.
        const original = await readFile(join(src, 'utils/lyrics/parserCore.ts'), 'utf8');
        const helper = original.match(/^const buildTimedWords = [\s\S]*?^};/m)?.[0];
        if (!helper) throw Error('Folia timed word helper not found');
        return (await transform('export ' + helper, { loader: 'ts' })).code;
      }
      if (id === '\0folia-custom-icons') return 'export default {};';
      if (id === '\0folia-unused-raw') return 'export const neteaseRaw = undefined;';
      if (id === '\0folia-stage-layers') return 'export const FoliumStageLayerSlot = () => null;';
      if (id === src.replaceAll('\\', '/') + '/index.css') {
        const css = await readFile(id, 'utf8');
        return css.replace('@import "tailwindcss";', '@import "' + join(dependencies, 'node_modules/tailwindcss/index.css').replaceAll('\\', '/') + '";');
      }
      if (id.startsWith('\0virtual:icu-folia-')) return 'throw new Error("Optional ICU data is unavailable"); export default "";';
    },
    transform(code, id) {
      if (/\/framer-motion\/dist\/(?:es\/components\/AnimatePresence\/PopChild\.mjs|cjs\/index\.js)$/.test(id.replaceAll('\\', '/'))) {
        // Keep popLayout exit styles in the renderer's own tree, not the Mono document.
        const anchor = 'const parent = root ?? document.head;';
        if (!code.includes(anchor)) throw Error('Folia popLayout style insertion changed');
        return code.replace(anchor, 'const tree = ref.current.getRootNode(); const parent = root ?? (tree.nodeType === 11 ? tree : document.head);');
      }
      const visualizerRoot = src.replaceAll('\\', '/') + '/components/visualizer/';
      if (id.startsWith(visualizerRoot) && id.slice(visualizerRoot.length).split('/').length === 2 && id.endsWith('/entry.tsx')) {
        return code.replace(/^ *renderSettingsPanel: props => <\w+ \{\.\.\.props\} \/>,\r?\n/gm, '');
      }
      if (id === src.replaceAll('\\', '/') + '/utils/coverUrl.ts') {
        // Mono resolves song artwork; Folia's source-specific resizing is not needed here.
        return code.replace(/export const get(Sized|Original)CoverUrl = [\s\S]*?\n};/g, (_, kind) =>
          'export const get' + kind + 'CoverUrl = (url: string | null | undefined): string => url ?? "";');
      }
      if (id === src.replaceAll('\\', '/') + '/utils/appSurface.ts') {
        return 'export const isMainAppSurface=false, isObsBrowserSourceSurface=false, isRemoteControlSurface=false, obsSourceKind=null;';
      }
      if (id.endsWith('/utils/lyrics/workerClient.ts')) {
        // The Client receives parsed lines from Mono; do not start Folia's separate parser worker.
        return 'export const parseLyricsAsync = async () => null, toWorkerLyricProcessingOptions = () => undefined; export const initLyricsWorker = () => { throw new Error("Mono already parsed the lyrics"); };';
      }
      if (id.endsWith('/visualizer/cappella/cappellaMessageLayout.ts')) {
        // Mono can supply almost identical lyric and artwork palette colors.
        // Keep the chat bubbles, but ensure the text contrasts with the local fill.
        const patched = code
          .replace(/(backgroundColor: )(mixColors\([^\r\n]+\)),([\s\S]*?textColor: )(theme\.(?:backgroundColor|primaryColor)),/g,
            (_, begin, fill, middle, color) => begin + fill + ',' + middle + 'legibleBubbleText(' + color + ', ' + fill + '),');
        if ((patched.match(/textColor: legibleBubbleText\(/g) ?? []).length !== 2) throw Error('Folia Cappella contrast patch did not match both chat sides');
        return 'import { getContrastRatio } from "@folia/utils/themeColorMath";\n' + patched +
          '\nfunction legibleBubbleText(text: string, fill: string) {' +
          'return getContrastRatio(text, fill) >= 4.5 ? text : getContrastRatio("#000", fill) >= getContrastRatio("#fff", fill) ? "#000" : "#fff"; }\n';
      }
      if (id.endsWith('/visualizer/VisualizerBackdrop.tsx')) return code.replace('renderBackground={entry.background !== false}', 'renderBackground={(entry.background !== false || Boolean(props.background?.mode)) && !props.background?.transparent}');
      if (id.endsWith('/analysis/drumHits.ts')) {
        if (!code.includes('const keep = (key: string, hits: DrumHits)')) throw Error('Missing Folia drum hit cache');
        return code.replace('const keep = (key: string, hits: DrumHits)','export const keep = (key: string, hits: DrumHits)');
      }
      if (id.endsWith('/analysis/stemRange.ts')) {
        return 'import { runPluginHtdemucs } from "@mono-drum-separation";\n'
          + code.replace('await runHtdemucsGpu(inLeft, inRight, { ...options, key: options.key ?? key })',
            'await runPluginHtdemucs(inLeft, inRight)');
      }
      if (id.endsWith('/tempera/VisualizerTempera.tsx')) {
        // Asset bytes come from authenticated Mono file storage. Decode them without a network request.
        return code.replace(/^import \{ loadTemperaLayerImageBlobs \} from .*;\r?\n/m, '')
          .replace('loadTemperaLayerImageBlobs(placements)', 'Promise.resolve(new Map())')
          .replace('await fetch(asset.url).then(response => response.blob())',
          'new Blob([Uint8Array.from(atob(asset.url.split(",")[1]), char => char.charCodeAt(0))], { type: asset.url.slice(5, asset.url.indexOf(";")) })');
      }
      if (id.endsWith('/nebbia/nebbiaGl.ts')) {
        return code.replace('const img = new Image();', 'const img = new Image();\n        img.crossOrigin = "anonymous";');
      }
      if (id.endsWith('/monet/monetBackgroundPipeline.ts')) {
        // The isolated page cannot create workers or load blob URLs. Keep Folia's paint routine.
        return 'import { MONET_BACKGROUND_WIDTH, MONET_BACKGROUND_HEIGHT, paintMonetBackground } from "./monetBackgroundPaint";\n'
          + code.replace('const picture = await paintOffThread({', 'const picture = await paintInPage({')
            .replace('const url = URL.createObjectURL(picture);', `const url = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(picture);
            });`)
          + `\nasync function paintInPage(request: PaintJob['request'], wanted: PaintJob['wanted']) {
            try {
              if (!wanted()) return undefined;
              const canvas = new OffscreenCanvas(MONET_BACKGROUND_WIDTH, MONET_BACKGROUND_HEIGHT);
              const context = canvas.getContext('2d');
              if (!context) return null;
              paintMonetBackground(context, request.image, request.colors, request.tuning, request.blurPx);
              return await canvas.convertToBlob({ type: 'image/jpeg', quality: .92 });
            } finally {
              request.image.close();
            }
          }`;
      }
    },
  };
}
