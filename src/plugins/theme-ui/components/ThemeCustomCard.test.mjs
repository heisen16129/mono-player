import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';
import { compileScript, parse } from '@vue/compiler-sfc';
import * as vue from 'vue';

function load(source, resolve) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(resolve, module, module.exports);
  return module.exports;
}

test('a theme thumbnail loads on first visibility and survives lyrics covering the page', async () => {
  let notify;
  let observing = false;
  const original = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = visible => { if (observing) callback([{ isIntersecting: visible }]); }; }
    observe() { observing = true; }
    disconnect() { observing = false; }
  };
  let app;
  try {
    const mediaSource = await readFile(new URL('../../../composables/useBackgroundResource.ts', import.meta.url), 'utf8');
    const media = load(mediaSource, id => {
      assert.equal(id, 'vue');
      return vue;
    });
    const source = await readFile(new URL('./ThemeCustomCard.vue', import.meta.url), 'utf8');
    const { descriptor } = parse(source);
    const compiled = compileScript(descriptor, { id: 'theme-card-test', inlineTemplate: true }).content;
    const widget = {
      __esModule: true,
      default: (props) => vue.h(props.src ? 'img' : 'span', props),
    };
    const card = load(compiled, id => id === 'vue' ? vue : id.endsWith('/useBackgroundResource') ? media : widget).default;
    const make = type => ({ type, children: [], attrs: {}, parent: null });
    const root = make('root');
    const renderer = vue.createRenderer({
      createElement: make, createText: () => make('text'), createComment: () => make('comment'),
      parentNode: node => node.parent,
      nextSibling: node => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
      insert(node, parent, anchor) {
        node.parent = parent;
        const at = anchor ? parent.children.indexOf(anchor) : -1;
        if (at < 0) parent.children.push(node); else parent.children.splice(at, 0, node);
      },
      remove(node) { if (node.parent) node.parent.children.splice(node.parent.children.indexOf(node), 1); node.parent = null; },
      patchProp(node, key, _, value) { node.attrs[key] = value; },
      setText() {}, setElementText() {},
    });
    let opens = 0, closes = 0;
    const Wrapped = media.withBackgroundMedia(card, { async theme(id, slot, path) {
      opens++;
      return { path, url: 'image:loaded', async close() { closes++; } };
    } });
    app = renderer.createApp(Wrapped, {
      authorLabel: 'Author', customPreviewStyle: () => ({}), deleteThemeText: 'Remove',
      selectedTheme: 'blueWhite', theme: { id: 'custom:plugin:test', preview: 'fixture', name: 'Test', variables: {} },
    });
    app.mount(root);
    await vue.nextTick();
    assert.equal(opens, 0);
    notify(true);
    await new Promise(resolve => setImmediate(resolve));
    const image = root.children[0].children[0].children.find(node => node.type === 'img');
    assert.equal(image.attrs.src, 'image:loaded');
    notify(false);
    await vue.nextTick();
    notify(true);
    await vue.nextTick();
    assert.equal(opens, 1);
    assert.equal(closes, 0);
    assert.equal(root.children[0].children[0].children.find(node => node.type === 'img'), image);
  } finally {
    app?.unmount();
    globalThis.IntersectionObserver = original;
  }
});
