import { groupFoliaAnimationFields, imageControls } from './animationGroups.mjs';
import { build } from 'vite';
import tailwind from '@tailwindcss/postcss';
import { readFile, writeFile, copyFile, mkdir, rename, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { animationFields, loadTunings } from './settings.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const upstream = resolve(process.env.FOLIA_SOURCE ?? join(root, '../../.reference/folia/upstream'));
const src = join(upstream, 'src');
const modesSource = await readFile(join(src, 'types/visualizerModes.ts'), 'utf8');
const labels = await readFile(join(src, 'i18n/locales/zh-CN.ts'), 'utf8');
const temperaFields = JSON.parse(await readFile(join(root, 'tempera-fields.json'), 'utf8'));
const tunings = await loadTunings(src, root);
const modes = [...modesSource.split('BUILTIN_VISUALIZER_MODES = [')[1].split(']')[0].matchAll(/'([^']+)'/g)]
  .map(([, mode]) => mode);

const drumFields = {
  tempera: { drum_inkFlash: '墨染奥行强度' },
  pendolo: { drum_drumhead: '仿真鼓面强度' },
  machi: { drum_drumRipple: '鼓点涟漪强度', drum_screenFlash: '大屏闪拍强度' },
};
const beatFields = {
  sonnet: { beat_lensTear: '推镜裂光强度' },
  diorama: { beat_ripple: '水镜涟漪强度' },
  hanabi: { beat_beatBursts: '随拍开花强度', beat_beatPulse: '随拍推镜强度' },
  machi: { beat_neonPulse: '霓虹随拍强度' },
  nebbia: {},
};
const subtitleFields = {
  overlaySubtitleEnabled: { type: 'boolean', title: '显示底部字幕', default: false },
  overlaySubtitleLayout: { type: 'string', title: '字幕内容', default: 'current+next',
    enum: ['current', 'current+next', 'current+next+next', 'translation', 'romanization', 'current+translation', 'current+romanization', 'current+translation+romanization'] },
  overlaySubtitleScale: { type: 'number', title: '字幕缩放', minimum: .85, maximum: 1.4, default: 1 },
  overlaySubtitleOpacity: { type: 'number', title: '字幕透明度', minimum: .2, maximum: 1, default: 1 },
  overlaySubtitleBackground: { type: 'boolean', title: '字幕背景', default: true },
  overlaySubtitleInheritFont: { type: 'boolean', title: '继承歌词字体', default: false },
  overlaySubtitleFont: { type: 'string', title: '字幕字体', default: 'system',
    enum: ['system', 'sans', 'serif', 'rounded', 'handwriting', 'mono', 'custom'] },
  overlaySubtitleCustomFont: { type: 'string', title: '自定义字幕字体', default: '' },
  overlaySubtitleAutoWeight: { type: 'boolean', title: '字幕字重自动', default: true },
  overlaySubtitleWeight: { type: 'number', title: '字幕字重', minimum: 100, maximum: 900, default: 400 },
  overlaySubtitleBlur: { type: 'boolean', title: '模糊下一句歌词', default: true },
};
const catalog = [];
for (const mode of modes) {
  const entry = await readFile(join(src, 'components/visualizer', mode, 'entry.tsx'), 'utf8');
  const key = entry.match(/labelKey: 'ui\.(\w+)'/)?.[1];
  const name = labels.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`))?.[1];
  if (!name) throw new Error(`Missing Folia label for ${mode}`);
  const filename = `${mode}.html`;
  const manifest = {
    schemaVersion: 1, apiVersion: 2, id: `org.mono.folia-lyrics.${mode}`,
    name: `Folia · ${name}`, version: mode === 'nebbia' ? '1.0.14' : mode in beatFields || mode in drumFields ? '1.0.15' : ['monet', 'cappella'].includes(mode) ? '1.0.7' : '1.0.6', minHostVersion: '0.1.0', dataVersion: 1,
    permissions: ['playback.read', 'lyrics.read', 'files.read', 'services.call', 'services.subscribe', 'playback.control'],
    modules: [{
      id: 'renderer', runtime: 'isolated-web', entry: filename, required: true, lyricsRenderer: true,
      requires: [{ serviceId: 'mono.playback-host-service', version: '^1.0.0', optional: true }],
    }],
  };
  const fields = animationFields(tunings[mode], labels, mode === 'tempera' ? temperaFields : undefined);
  for (const [key, title] of Object.entries({ ...drumFields[mode], ...beatFields[mode] })) {
    fields[key + '_enabled'] = { type: 'boolean', title: title.replace(/强度$/, ''), default: true };
    fields[key] = { type: 'number', title, minimum: 0, maximum: 2, default: 1 };
  }
  if (Object.keys(fields).length) {
    manifest.permissions.push('config.read', 'config.write');
    manifest.configSchema = { fields };
  }
  if (['tempera', 'monet', 'cappella'].includes(mode)) {
    manifest.permissions.push('storage.files.read', 'storage.files.write', 'storage.files.delete');
    manifest.modules[0].requires.push({ serviceId: 'mono.file-storage-host-service', version: '^1.0.0', optional: true });
    fields.canvasImages = { type: 'string', title: mode === 'monet' ? '立绘图片' : '画布图片', default: '[]', maxLength: 4096, secret: true };
    if (mode === 'monet') fields.portraitSource = { type: 'string', title: '立绘来源', default: 'cover', enum: ['cover', 'custom'], secret: true };
    if (mode === 'cappella') {
      fields.avatarSource.enum = [...fields.avatarSource.enum, 'custom'];
      fields.emojiPackSource = { type: 'string', title: '表情来源', default: 'builtin', enum: ['builtin', 'custom'] };
    }
  }
  catalog.push({ mode, name, fields: { ...fields, ...subtitleFields,
    ...(!/background:\s*false/.test(entry) ? { useStyleDefaultBackground: { type: 'boolean', title: '默认背景', default: false, hidden: true } } : {}),
  }, hasDefaultBackground: !/background:\s*false/.test(entry) });
}
await writeFile(join(root, 'styles.json'), JSON.stringify(catalog, null, 2) + '\n');
const shared = join(root, 'dist');
await build({
  root, configFile: false, base: './',
  build: { outDir: shared, assetsInlineLimit: 0 },
  esbuild: { jsx: 'automatic' },
  define: {
    localStorage: 'globalThis.foliaStorage',
    'window.localStorage': 'globalThis.foliaStorage',
    __APP_VERSION__: JSON.stringify('Mono'),
  },
  resolve: { alias: { '@folia': src, '@': src,
    '@mono-drum-separation': join(root, 'separateDrums.ts'),
    '@folia-model-manifest': join(upstream, 'shared/modelManifest.json') } },
  css: { postcss: { plugins: [tailwind({ base: src })] } },
  worker: { format: 'es', plugins: () => [upstreamDependencies()] },
  plugins: [upstreamDependencies()],
});

function upstreamDependencies() {
  return {
    name: 'folia-plugin-dependencies',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id === 'lucide-react/dynamicIconImports') return '\0folia-custom-icons';
      if (id === './neteaseRaw' && importer?.endsWith('/neteaseProvider.ts')) return '\0folia-unused-raw';
      if (id.endsWith('/mods/folium/registries/stageLayers')) return '\0folia-stage-layers';
      if (id === 'virtual:folia-locale-zh-TW') return join(src, 'i18n/locales/zh-CN.ts');
      if (id.startsWith('virtual:icu-folia-')) return '\0' + id;
      if (!importer?.replaceAll('\\', '/').startsWith(upstream.replaceAll('\\', '/')) || !/^[\w@][^:]*$/.test(id)) return;
      return this.resolve(id, join(root, 'main.tsx'), { skipSelf: true });
    },
    async load(id) {
      if (id === '\0folia-custom-icons') return 'export default {};';
      if (id === '\0folia-unused-raw') return 'export const neteaseRaw = undefined;';
      if (id === '\0folia-stage-layers') return 'export const FoliumStageLayerSlot = () => null;';
      if (id === src.replaceAll('\\', '/') + '/index.css') {
        const css = await readFile(id, 'utf8');
        return css.replace('@import "tailwindcss";', '@import "' + join(root, 'node_modules/tailwindcss/index.css').replaceAll('\\', '/') + '";');
      }
      if (id.startsWith('\0virtual:icu-folia-')) return 'throw new Error("Optional ICU data is unavailable"); export default "";';
    },
    transform(code, id) {
      const visualizerRoot = src.replaceAll('\\', '/') + '/components/visualizer/';
      if (id.startsWith(visualizerRoot) && id.slice(visualizerRoot.length).split('/').length === 2 && id.endsWith('/entry.tsx')) {
        return code.replace(/^ *renderSettingsPanel: props => <\w+ \{\.\.\.props\} \/>,\r?\n/gm, '');
      }
      if (id.endsWith('/visualizer/VisualizerBackdrop.tsx')) return code.replace('renderBackground={entry.background !== false}', 'renderBackground={(entry.background !== false || Boolean(props.background?.mode)) && !props.background?.transparent}');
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

await copyFile(join(upstream, 'LICENSE'), join(shared, 'LICENSE'));
await copyFile(join(root, 'NOTICE.md'), join(shared, 'NOTICE.md'));
const defaultBackgroundStyles = catalog.filter(style => style.hasDefaultBackground);
const rendererThumbnails = Object.fromEntries(await Promise.all(defaultBackgroundStyles.map(async ({ mode }) => [
  `org.mono.folia-lyrics.${mode}`,
  (await readFile(join(root, 'background-thumbnails', `${mode}.jpg`))).toString('base64'),
])));
const lyricsStyles = catalog.map((style, variant) => {
  const id = `org.mono.folia-lyrics.${style.mode}`;
  const fields = Object.entries(style.fields)
    .filter(([key, field]) => key !== 'useStyleDefaultBackground' && (!field.secret || key === 'portraitSource'))
    .map(([key, field]) => ({
      key, label: field.title, defaultValue: field.default,
      type: field.type === 'boolean' ? 'switch' : field.type === 'number' ? 'number' : field.enum ? 'select' : 'text',
      ...(field.type === 'number' ? { min: field.minimum, max: field.maximum, step: .01 } : {}),
      ...(field.enum ? { options: field.enum.map(value => ({ value, label: value })) } : {}),
    }));
  return { id, name: `Folia · ${style.name}`, variant, storageKey: style.mode, edgeToEdge: true,
    fillPreview: true, expandedSettings: true, subtitleTracks: true,
    fields: groupFoliaAnimationFields(id, fields),
    imageControls: imageControls[style.mode],
    privateFields: style.hasDefaultBackground ? ['useStyleDefaultBackground'] : [],
  };
});
const manifest = {
  schemaVersion: 1, apiVersion: 2, id: 'org.mono.folia-lyrics', name: 'Folia 歌词样式',
  author: 'chthollyphile 和 Folia 贡献者（原作） · 移植：Mono',
  description: '提供 Folia 的多种歌词样式、背景与字幕效果。',
  version: '2.0.27', minHostVersion: '0.1.0', dataVersion: 1,
  iconWebp: (await readFile(join(root, 'icon.webp'))).toString('base64'),
  permissions: ['playback.read', 'lyrics.read', 'files.read', 'services.call', 'services.subscribe',
    'playback.control', 'config.read', 'config.write', 'storage.files.read', 'storage.files.write', 'storage.files.delete'],
  modules: [{ id: 'renderer', runtime: 'isolated-web', entry: 'index.html', required: true, lyricsRenderer: true, lyricsStyles, uiSlots: [{ id: 'subtitle', slot: 'settings.lyrics.style.tab', kind: 'keyed', label: '字幕', view: 'config',
      order: 40, fields: Object.keys(subtitleFields), rendererIds: catalog.map(style => `org.mono.folia-lyrics.${style.mode}`) },
      { id: 'default-background', slot: 'settings.lyrics.background.types.rows', kind: 'list', label: '默认',
        view: 'default-background', configKey: 'useStyleDefaultBackground', rendererThumbnails, rendererIds: defaultBackgroundStyles
          .map(style => `org.mono.folia-lyrics.${style.mode}`) },
    ],
    requires: [{ serviceId: 'mono.playback-host-service', version: '^1.0.0', optional: true },
      { serviceId: 'mono.file-storage-host-service', version: '^1.0.0', optional: true }] }],
  configSchema: { fields: Object.fromEntries(catalog.flatMap(style => [
    [style.mode, { type: 'string', title: style.name, default: '{}', maxLength: 4096, secret: true, showInPluginManager: false }],
    ...(['tempera', 'monet', 'cappella'].includes(style.mode)
      ? [[style.mode + 'Images', { type: 'string', title: style.name + '图片', default: '[]', maxLength: 4096, secret: true, showInPluginManager: false }]] : []),
  ])) },
};
await writeFile(join(shared, 'manifest.json'), JSON.stringify(manifest) + '\n');
if (process.argv.includes('--pack')) {
  const output = join(root, 'packages');
  await mkdir(output, { recursive: true });
  const temporary = join(output, `${randomUUID()}.mono-plugin`);
  try {
    const result = process.env.MONO_PLUGIN_PACKAGER
      ? spawnSync(process.env.MONO_PLUGIN_PACKAGER, [shared, temporary], { stdio: 'inherit' })
      : spawnSync(process.execPath, [join(root, '../../scripts/pack-plugin.mjs'), shared, temporary], { stdio: 'inherit' });
    if (result.error || result.status !== 0) throw result.error ?? new Error('Packaging failed');
    await rename(temporary, join(output, 'folia-lyrics-2.0.27.mono-plugin'));
  } finally { await rm(temporary, { force: true }); }
}
