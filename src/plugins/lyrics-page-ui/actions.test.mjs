import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./actions.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const module = { exports: {} };
new Function('module', 'exports', outputText)(module, module.exports);

test('the titlebar wallpaper action only toggles a ready wallpaper and resets on close', () => {
  const actions = module.exports.createLyricsPageActions({ fullscreen: false });
  const observed = [];
  actions.subscribe(() => {
    const { wallpaperAvailable, wallpaperInteractive } = actions.getSnapshot();
    observed.push([wallpaperAvailable, wallpaperInteractive]);
  });
  actions.toggleWallpaperInteraction();
  assert.deepEqual(observed, []);
  actions.setWallpaperAvailable(true);
  actions.toggleWallpaperInteraction();
  actions.setWallpaperAvailable(true);
  actions.toggleWallpaperInteraction();
  actions.toggleWallpaperInteraction();
  actions.setWallpaperAvailable(false);
  actions.toggleWallpaperInteraction();
  assert.deepEqual(observed, [
    [true, false], [true, true], [true, false], [true, true], [false, false],
  ]);
});

test('toolbar sync updates the shared offset, resets it, and stays off the main dock', async () => {
  const { parse, compileScript } = await import('@vue/compiler-sfc');
  const vue = await import('vue');
  const actions = module.exports.createLyricsPageActions({ fullscreen: false });
  const snapshot = vue.shallowRef(actions.getSnapshot());
  const stop = actions.subscribe(() => { snapshot.value = actions.getSnapshot(); });
  const component = { exports: {} };
  const source = await readFile(new URL('./LyricsSyncAction.vue', import.meta.url), 'utf8');
  const sfc = compileScript(parse(source).descriptor, { id: 'sync', inlineTemplate: true }).content;
  const { outputText } = ts.transpileModule(sfc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  new Function('require', 'module', 'exports', outputText)(id => ({
    vue,
    '@lucide/vue': { TimerReset: () => vue.h('svg') },
    '../ui-language/uiText': { uiText: value => value },
    './useActions': { useLyricsPageActions: () => ({
      service: vue.shallowRef(actions),
      isLyricSyncOpen: vue.computed({ get: () => snapshot.value.syncOpen, set: actions.setSyncOpen }),
      lyricTimeOffset: vue.computed({ get: () => snapshot.value.timeOffset, set: actions.setTimeOffset }),
      shiftLyricTiming: actions.shiftTiming,
    }) },
  }[id]), component, component.exports);
  const node = kind => ({ kind, parent: null, children: [], props: {}, text: '' });
  const renderer = vue.createRenderer({
    createElement: node, createText: () => node('text'), createComment: () => node('comment'),
    parentNode: child => child.parent, nextSibling: child => child.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
    insert(child, parent, anchor) {
      child.parent = parent;
      const index = parent.children.indexOf(anchor);
      if (index < 0) parent.children.push(child); else parent.children.splice(index, 0, child);
    },
    remove(child) { if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1); },
    patchProp(child, name, _, value) { child.props[name] = value; },
    setText(child, text) { child.text = text; }, setElementText(child, text) { child.text = text; },
  });
  const root = node('root');
  const scene = vue.ref('dock');
  const track = vue.shallowRef(null);
  const app = renderer.createApp({ render: () => vue.h(component.exports.default, { scene: scene.value, track: track.value }) });
  const find = (parent, match) => match(parent) ? parent : parent.children.map(child => find(child, match)).find(Boolean);
  const trigger = () => find(root, child => String(child.props.class).includes('lyrics-sync-trigger'));
  const click = label => find(root, child => child.kind === 'button' && child.text === label).props.onClick();
  const offset = () => find(root, child => child.kind === 'output')?.text;
  app.mount(root);
  try {
    assert.equal(trigger(), undefined);
    scene.value = 'lyrics';
    await vue.nextTick();
    assert.equal(trigger().props.disabled, true);
    track.value = {};
    await vue.nextTick();
    trigger().props.onClick();
    await vue.nextTick();
    assert.equal(offset(), '0.0 s');
    click('+0.1');
    click('+0.1');
    click('\u22120.1');
    await vue.nextTick();
    assert.equal(snapshot.value.timeOffset, 0.1);
    assert.equal(offset(), '+0.1 s');
    click('0');
    await vue.nextTick();
    assert.equal(snapshot.value.timeOffset, 0);
    trigger().props.onClick();
    await vue.nextTick();
    assert.equal(offset(), undefined);
  } finally { app.unmount(); stop(); }
});
