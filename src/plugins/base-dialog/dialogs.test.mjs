import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileScript, parse } from '@vue/compiler-sfc';
import { renderToString } from '@vue/server-renderer';
import * as vue from 'vue';
import * as icons from '@lucide/vue';
import ts from 'typescript';

async function load(file, imports) {
  const url = new URL(file, import.meta.url);
  const source = await readFile(url, 'utf8');
  const script = file.endsWith('.vue')
    ? compileScript(parse(source, { filename: fileURLToPath(url).replaceAll('\\', '/') }).descriptor, {
      id: file, inlineTemplate: true, fs: { fileExists: existsSync, readFile: path => readFileSync(path, 'utf8') },
    }).content : source;
  const compiled = ts.transpileModule(script, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(name => {
    const value = imports[name] ?? (name === 'vue' ? vue : undefined);
    assert.ok(value, `Unexpected import: ${name}`);
    return value;
  }, module, module.exports);
  return module.exports;
}
const dialogService = await load('./vue.ts', {});
const BaseDialog = (await load('./components/BaseDialog.vue', {
  '@lucide/vue': icons,
  '../../../plugin-host/ui/windowDrag': { shouldSkipWindowDrag: () => true },
})).default;
const MediaCropDialog = (await load('../../components/media/MediaCropDialog.vue', {
  '../../plugins/base-dialog/vue': dialogService,
  '../../plugins/ui-language/settingsText': { settingsText: key => key },
})).default;
async function markup(component, props = {}, slots = {}) {
  const context = {};
  const html = await renderToString(vue.createSSRApp({ render: () => vue.h(component, props, slots) }), context);
  return html + Object.values(context.teleports ?? {}).join('');
}
function checkMask(html) {
  assert.match(html.replace(/\s/g, ''), /--base-dialog-overlay-background:rgba\(0,0,0,0\.45\)/);
}

test('the common dialog supplies a 45 percent black mask by default', async () => {
  const html = await markup(BaseDialog, { title: '扫描本地音乐', label: '扫描本地音乐', closeLabel: '关闭' });
  checkMask(html);
  assert.match(html, /--base-dialog-backdrop-filter:none/);
  assert.doesNotMatch(html, /base-dialog-header-actions/);
});

test('header actions appear between the title and the common close button', async () => {
  const html = await markup(BaseDialog, { title: '音频效果器', label: '音频效果器', closeLabel: '关闭' }, {
    'header-actions': () => vue.h('button', { class: 'test-header-action' }, '音频处理'),
  });
  const header = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.ok(header.indexOf('音频效果器') < header.indexOf('test-header-action'));
  assert.ok(header.indexOf('test-header-action') < header.indexOf('aria-label="关闭"'));
  assert.match(header, /base-dialog-header-actions/);
});

const audioMessages = JSON.parse(await readFile(new URL('../ui-language/settings-messages.json', import.meta.url), 'utf8'));
const audioText = { settingsText: key => audioMessages[key]['zh-CN'] };
const equalizerModel = await load('../audio-effects/components/equalizerModel.ts', { '../../ui-language/settingsText': audioText });
const EqualizerBody = vue.defineComponent({ render: () => vue.h('div', '频段增益') });
const AudioEqualizerDialog = (await load('../audio-effects/components/AudioEqualizerDialog.vue', {
  './AudioEqualizer.vue': { default: EqualizerBody },
  '../../base-dialog/vue': dialogService,
  '../../ui-language/settingsText': { settingsText: key => audioMessages[key]['zh-CN'] },
})).default;

test('audio effects use the common header actions and a single common close button', async () => {
  const component = dialogService.withBaseDialog(AudioEqualizerDialog, { 'mono.base.dialog': { component: BaseDialog } });
  const html = await markup(component);
  const header = html.match(/<header[\s\S]*?<\/header>/)[0];
  assert.match(header, /音频效果器/);
  assert.match(header, /频段均衡与音频效果/);
  assert.match(header, /base-dialog-header-actions[\s\S]*?音频处理已关闭/);
  assert.match(header, /type="checkbox" disabled/);
  assert.equal((html.match(/aria-label="关闭"/g) ?? []).length, 1);
  assert.match(html, /频段增益/);
  checkMask(html);
});

test('the playback action links its button to a dismissible equalizer popover', async () => {
  const Action = (await load('../audio-effects/components/PlayerEqualizerAction.vue', {
    '@lucide/vue': icons,
    './AudioEqualizer.vue': { default: EqualizerBody },
    '../../ui-language/settingsText': audioText,
  })).default;
  const html = await markup(Action);
  const target = html.match(/popovertarget="([^"]+)"/)?.[1];
  assert.ok(target);
  assert.ok(html.includes(`id="${target}"`));
  const panel = html.match(/<section[^>]+>/)?.[0] ?? '';
  assert.match(panel, /popover="auto"/);
  assert.match(panel, /role="dialog"/);
  assert.match(panel, /aria-label="音频均衡器"/);
  assert.doesNotMatch(html, /频段增益/);
});

for (const compact of [false, true]) test(`the ${compact ? 'quick' : 'full'} equalizer saves enabled changes and applies presets`, async () => {
  const mounts = [], saved = [];
  const initial = { enabled: true, gains: [...equalizerModel.presets[1].gains], effects: { ...equalizerModel.presets[1].effects }, mode: 'Lo-Fi' };
  const AudioEqualizer = (await load('../audio-effects/components/AudioEqualizer.vue', {
    vue: { ...vue, onMounted: callback => mounts.push(callback) },
    '@lucide/vue': icons,
    '../../ui-slots/renderer': { SlotOutlet: EqualizerBody },
    './EqualizerBands.vue': { default: EqualizerBody },
    './equalizerModel': equalizerModel,
    '../../ui-language/settingsText': audioText,
    '../services/equalizer': { useEqualizer: () => ({
      readEqualizer: async () => structuredClone(initial),
      saveEqualizer: async value => { saved.push(value); },
    }) },
  })).default;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  const scope = vue.effectScope();
  let controls;
  try {
    const render = scope.run(() => AudioEqualizer.setup({ compact }, { emit: () => {}, expose: value => { controls = vue.proxyRefs(value); } }));
    assert.equal(controls.ready, false);
    controls.setEnabled(true);
    assert.equal(controls.enabled, false);
    assert.equal(saved.length, 0);
    await mounts[0]();
    assert.equal(controls.ready, true);
    assert.equal(controls.enabled, true);
    controls.setEnabled(false);
    assert.equal(controls.enabled, false);
    assert.deepEqual(saved[0], { ...initial, enabled: false });
    await Promise.resolve();
    controls.setEnabled(true);
    assert.deepEqual(saved[1], initial);
    await Promise.resolve();

    function nodesOf(node, type) {
      if (node?.type === type) return [node];
      return Array.isArray(node?.children) ? node.children.flatMap(child => nodesOf(child, type)) : [];
    }
    const presetButtons = nodesOf(render({}, []), 'button');
    assert.equal(presetButtons.some(button => button.props?.class === 'add'), !compact);
    const metal = presetButtons.find(button => button.children === '重金属');
    assert.ok(metal);
    metal.props.onClick();
    assert.deepEqual(saved[2], {
      enabled: true, mode: 'melune.metal', gains: [4, 4.1, 5.4, 4.7, 1.1, -2, -0.7, 0.8, 3.2, 4],
      effects: equalizerModel.neutralEffects(),
    });
    await Promise.resolve();
    const customPreset = presetButtons.find(button => button.children === '自定义 1');
    assert.ok(customPreset);
    customPreset.props.onClick();
    assert.deepEqual(saved[3], { enabled: true, mode: '自定义 1', gains: Array(10).fill(0), effects: equalizerModel.neutralEffects() });
    await Promise.resolve();
    const [bands] = nodesOf(render({}, []), EqualizerBody).filter(node => node.props?.onChange);
    assert.equal(bands.props.compact, compact);
    bands.props.onChange(3, 2.7);
    assert.deepEqual(saved[4], { ...saved[3], gains: [0, 0, 0, 2.7, 0, 0, 0, 0, 0, 0] });
  } finally {
    scope.stop();
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

test('crop dialogs use the injected common dialog and retain their content and actions', async () => {
  const component = dialogService.withBaseDialog(MediaCropDialog, { 'mono.base.dialog': { component: BaseDialog } });
  const html = await markup(component, { title: '编辑封面', zIndex: 380 }, {
    default: () => vue.h('div', { class: 'test-crop-stage' }, '裁切区域'),
    actions: () => vue.h('button', { class: 'primary' }, '保存'),
    status: () => vue.h('p', { role: 'status' }, '导出状态'),
  });
  checkMask(html);
  assert.match(html, /base-dialog-overlay/);
  assert.match(html, /--base-dialog-z-index:380/);
  for (const content of ['编辑封面', 'test-crop-stage', 'crop-actions', '保存', '导出状态']) assert.ok(html.includes(content));
  assert.doesNotMatch(html, /crop-mask/);
});

test('saving blocks crop close actions while an idle crop can close', async () => {
  let attrs, closed = 0;
  const probe = vue.defineComponent({ inheritAttrs: false, setup(_, context) {
    attrs = context.attrs;
    return () => vue.h('div', context.slots.default?.());
  } });
  const component = dialogService.withBaseDialog(MediaCropDialog, { 'mono.base.dialog': { component: probe } });
  for (const busy of [true, false]) {
    await markup(component, { title: '编辑封面', zIndex: 380, busy, onClose: () => { closed++; } });
    assert.equal(attrs['close-disabled'], busy);
    assert.equal(attrs['close-on-overlay'], !busy);
    attrs.onClose();
    assert.equal(closed, busy ? 0 : 1);
  }
});

test('interface settings provide the common dialog service to background cropping', async () => {
  let registered;
  const Panel = vue.defineComponent({ setup: () => () => vue.h(MediaCropDialog, { title: '裁切背景媒体', zIndex: 180 }) });
  const identity = component => component;
  const entry = await load('../settings-interface-ui/index.ts', {
    './services/wallpaperLibrary': { mountWallpaperLibrary: async () => {} },
    '../remote-client/vue': { withPluginContext: identity },
    '../base-dialog/vue': dialogService,
    '../../composables/useArtworkResource': { withArtwork: identity },
    '../ui-settings/registerTab': { registerSettingsTab: (_ctx, _tab, component) => { registered = component; } },
    './InterfaceSettingsPanel.vue': { default: Panel },
    '../../platform/backgroundMedia': { createBackgroundMedia: () => ({}) },
    '../../composables/useBackgroundResource': { withBackgroundMedia: identity },
  });
  await entry.apply({ remote: { $mount: async () => {} }, 'mono.base.dialog': { component: BaseDialog }, 'mono.storage-files': {} });
  const html = await markup(registered);
  checkMask(html);
  assert.match(html, /裁切背景媒体/);
  const manifest = JSON.parse(await readFile(new URL('../settings-interface-ui/manifest.json', import.meta.url), 'utf8'));
  assert.ok(manifest.modules[0].requires.some(item => item.serviceId === 'mono.base.dialog'));
});

test('lyrics style uses one common title bar and retains the preview, styles and settings', async () => {
  const renderer = { id: 'classic', name: 'Mono' };
  const tabs = [{ id: 'animation', label: '歌词动画', englishLabel: 'Animation' }, { id: 'font', label: '字体', englishLabel: 'Font' }];
  const locale = vue.ref('zh-CN');
  const messages = JSON.parse(await readFile(new URL('../ui-language/settings-messages.json', import.meta.url), 'utf8'));
  const LyricsStyleDialog = (await load('../settings-lyrics-ui/components/LyricsStyleDialog.vue', {
    '@lucide/vue': icons,
    '../../ui-language/settingsText': { settingsText: key => messages[key][locale.value] },
    '../../ui-language/translations': { translationLocale: locale, translations: { scope: () => ({ t: (_, fallback) => fallback }) } },
    '../sampleCover': { sampleCover: 'sample-cover.jpg' },
    '../../base-dialog/vue': dialogService,
    '../../lyrics-renderers/useSettings': { useLyricsRendererSettings: () => ({
      activeRenderer: vue.ref(renderer), activeRendererId: vue.ref(renderer.id),
      activeRendererConfig: vue.ref({}), rendererPlugins: vue.ref([renderer]),
      selectLyricsRenderer: () => {}, saveLyricsRendererConfig: async () => {},
    }) },
    '../../../stores/player': { usePlayerStore: () => ({ currentTrack: null }) },
    '../../../composables/useArtworkResource': { useArtworkResource: () => ({ url: vue.ref('cover.jpg') }) },
    '../../ui-slots/renderer': { SlotOutlet: vue.defineComponent({ render: () => vue.h('div', '动画设置内容') }) },
    '../../remote-client/vue': { usePluginContext: () => ({
      'mono.lyrics-style-tabs': { getSnapshot: () => tabs, subscribe: () => () => {} },
    }) },
    '../registerStyleTab': { lyricsStyleTabSlot: 'lyrics.style-tab' },
    './LyricsStylePreview.vue': { default: vue.defineComponent({ render: () => vue.h('div', '歌词预览') }) },
    '../../lyrics-renderers/appearance': { defaultAppearance: {} },
    '../../../stores/player/constants': { fallbackSettings: {} },
    '../../lyrics-renderers/composables/useLyricsAppearance': { useLyricsAppearance: () => ({ settings: vue.ref({}), update: async () => {} }) },
  })).default;
  const component = dialogService.withBaseDialog(LyricsStyleDialog, { 'mono.base.dialog': { component: BaseDialog } });
  const html = await markup(component);
  const headers = html.match(/<header[\s\S]*?<\/header>/g);
  assert.equal(headers.length, 1);
  assert.match(headers[0], /base-dialog-head[\s\S]*?<h2[^>]*>歌词样式<\/h2>/);
  assert.match(headers[0], /aria-label="关闭歌词样式"/);
  assert.doesNotMatch(html, /返回设置|style-editor-titlebar/);
  for (const content of ['歌词预览', 'aria-label="歌词样式"', 'Mono', '样式设置分类', '动画设置内容']) assert.ok(html.includes(content));
  assert.match(html, /--base-dialog-z-index:170/);
  checkMask(html);
  locale.value = 'en-US';
  const english = await markup(component);
  assert.match(english, /<h2[^>]*>Lyrics style<\/h2>/);
  assert.match(english, />Animation<\/button>/);
  assert.match(english, />Font<\/button>/);
});
