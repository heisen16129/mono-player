import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { compileTemplate, parse } from 'vue/compiler-sfc';

const vueUrl = pathToFileURL(createRequire(import.meta.url).resolve('vue/dist/vue.cjs.js')).href;
const { createRenderer, defineComponent, h, nextTick, onUnmounted, ref, Teleport } = await import(vueUrl);
async function moduleUrl(relative, dependencies = {}) {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript,' + encodeURIComponent(outputText.replace(/from ['"]([^'"]+)['"]/g,
    (match, key) => dependencies[key] ? 'from ' + JSON.stringify(dependencies[key]) : match));
}
const addresses = await moduleUrl('./replacementAddress.ts');
const pluginPages = await moduleUrl('../plugin-manager-ui/utils/pluginPages.ts', { '../../ui-slots/replacementAddress': addresses });
const { hasStandalonePluginPage } = await import(pluginPages);
const { createPageRegistry } = await import(await moduleUrl('./pages.ts', { './replacementAddress': addresses }));
const bridge = await moduleUrl('../../plugin-host/pages/trackPage.ts');
const { trackPagePermissions } = await import(bridge);
const { authorizedReplacementAddress, pageReplacementPermission, homeLayoutAddress } = await import(addresses);
const outletUrl = await moduleUrl('./ReplacementOutlet.ts', { vue: vueUrl });
const { default: ReplacementOutlet } = await import(outletUrl);
const registryUrl = await moduleUrl('./registry.ts');
const { createSlotRegistry, applicationSlotOwner } = await import(registryUrl);
const backgroundUrl = await moduleUrl('../lyrics-background/outlet.ts', { vue: vueUrl });
const { LyricsHostBackgroundOutlet, lyricsHostBackgroundSlot } = await import(backgroundUrl);
const controlsOutletUrl = await moduleUrl('../playback-bar/controlsOutlet.ts', { vue: vueUrl });
const { PlaybackControlsOutlet, playerControlsSlot } = await import(controlsOutletUrl);
const hostSlotsUrl = await moduleUrl('./appHostSlots.ts', { '../lyrics-background/outlet': backgroundUrl,
  '../playback-bar/controlsOutlet': controlsOutletUrl });
const { appHostSlots } = await import(hostSlotsUrl);
const windowAnchorUrl = await moduleUrl('../content/external-pages/windowSlotAnchor.ts');
const rendererUrl = await moduleUrl('./renderer.ts', { vue: vueUrl, './ReplacementOutlet': outletUrl,
  './replacementAddress': addresses, '../content/external-pages/windowSlotAnchor': windowAnchorUrl,
  './registry': registryUrl, './appHostSlots': hostSlotsUrl, '../lyrics-background/outlet': backgroundUrl, '../playback-bar/controlsOutlet': controlsOutletUrl });
const { createNotificationsService } = await import(await moduleUrl('../notifications/model.ts'));
const { createSlotRoot, createUIRenderer, SlotOutlet, useNativeWindowPanels } = await import(rendererUrl);
const managerPageService = await moduleUrl('../plugin-manager-ui/services/pageService.ts');
const { createExternalPageCatalog } = await import(await moduleUrl('../content/external-pages/catalog.ts', { vue: vueUrl, '../../ui-slots/replacementAddress': addresses, '../../plugin-manager-ui/services/pageService': managerPageService, '../../plugin-manager-ui/utils/pluginPages': pluginPages }));
const { usePageSlotOutlet } = await import(await moduleUrl('./PageSlotOutlet.ts', {
  vue: vueUrl, './renderer': rendererUrl, './replacementAddress': addresses,
  './ReplacementOutlet': await moduleUrl('./ReplacementOutlet.ts', { vue: vueUrl }),
}));
const { createPackageSlotCatalog } = await import(await moduleUrl('../content/packageSlotCatalog.ts', {
  '../../plugin-host/pages/trackPage': bridge, '../ui-slots/replacementAddress': addresses,
}));
const { createReplacementChoices } = await import(await moduleUrl('../content/replacementChoices.ts'));
const all = 'page.all-songs', recent = 'page.recent-played', listTarget = all + '#track-list';
const define = key => ({ key, matches: () => true, resolve: (_context, props) => ({ key, props }) });
const next = () => new Promise(resolve => setImmediate(resolve));

test('registered pages need no opt-in field, and page/list state is independent', () => {
  const pages = createPageRegistry();
  assert.throws(() => pages.registerReplacement({ target: all, id: 'wall', component: {} }), /Unknown/);
  const close = pages.register(define(all));
  const remove = pages.registerReplacement({ target: all, id: 'wall', component: {} });
  pages.registerReplacement({ target: listTarget, id: 'cards', component: {} });
  assert.equal(pages.select({}).key, all);
  assert.equal(pages.resolveReplacement(all)?.id, 'wall');
  assert.equal(pages.resolveReplacement(listTarget)?.id, 'cards');
  assert.throws(() => pages.registerReplacement({ target: all, id: 'other', component: {} }), /already registered/);
  assert.throws(() => pages.registerReplacement({ target: all + '#bad#nested', id: 'bad', component: {} }), /Unknown/);
  const original = pages.resolveReplacement(all);
  pages.rejectReplacement(original);
  assert.equal(pages.resolveReplacement(all), undefined);
  assert.equal(pages.resolveReplacement(listTarget)?.id, 'cards');
  close();
  assert.equal(pages.resolveReplacement(listTarget), undefined);
  pages.register(define(all));
  pages.registerReplacement({ target: all, id: 'fresh', component: {} });
  remove(); pages.rejectReplacement(original);
  assert.equal(pages.resolveReplacement(all)?.id, 'fresh');
});

test('legacy and generic manifests land in the same registry; conflicts retain the active package', async () => {
  const packagesFor = (id, key, slot = 'library.page-replacement', grants = slot === 'library.page-replacement' ? [...trackPagePermissions] : [pageReplacementPermission]) => ({
    manifest: { id, dataVersion: 1, modules: [{ id: 'page', runtime: 'isolated-web',
      uiSlots: [{ id: 'wall', slot, kind: 'keyed', view: 'page', key }] }] },
    trust: 'untrusted', desired: 'enabled', revision: id + '-rev', dataVersion: 1, grants,
  });
  const pages = createPageRegistry();
  const wall = packagesFor('wall', all), cards = packagesFor('cards', all, 'page.replacement.track-list');
  const other = packagesFor('other', all, 'page.replacement');
  const denied = packagesFor('unauthorized', all, 'page.replacement', []);
  const legacyOverreach = packagesFor('legacy-overreach', recent);
  const newPage = packagesFor('new-page', recent, 'page.replacement');
  let packages = [wall, cards, denied, legacyOverreach, newPage], initialReads = 0, changed;
  const host = { list: async () => { initialReads++; return packages; }, subscribe: fn => { changed = fn; return () => {}; },
    report: error => { throw error; } };
  const stop = createPackageSlotCatalog({}, host, {}, undefined, undefined, {
    owner: pages.replacementOwner, subscribe: pages.subscribe,
    register: (target, entry) => pages.registerReplacement({ target, id: entry.manifest.id, component: {} }),
  });
  try {
    await next();
    assert.equal(pages.resolveReplacement(all), undefined);
    const release = pages.register(define(all));
    pages.register(define(recent));
    await next();
    assert.equal(initialReads, 1);
    assert.equal(pages.resolveReplacement(all)?.id, 'wall');
    assert.equal(pages.resolveReplacement(recent)?.id, 'new-page');
    assert.equal(pages.resolveReplacement(listTarget)?.id, 'cards');
    const original = pages.resolveReplacement(all);
    packages = [...packages, other]; changed(); await next();
    assert.equal(pages.resolveReplacement(all), original);
    assert.equal(pages.resolveReplacement(listTarget)?.id, 'cards');
    packages = [wall, cards]; changed(); await next();
    release(); pages.register(define(all)); await next();
    assert.notEqual(pages.resolveReplacement(all), original);
    assert.equal(pages.resolveReplacement(all)?.id, 'wall');
    packages = [{ ...wall, desired: 'disabled' }, cards]; changed(); await next();
    assert.equal(pages.resolveReplacement(all), undefined);
    assert.equal(pages.resolveReplacement(listTarget)?.id, 'cards');
  } finally { stop(); }
});

function node(name, text = '') { return { name, text, children: [], parent: null, props: {} }; }
function testRenderer() {
  function remove(child) {
    if (!child.parent) return;
    child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = null;
  }
  return createRenderer({
    createElement: name => node(name), createText: text => node('#text', text), createComment: text => node('#comment', text),
    setText: (target, text) => { target.text = text; }, setElementText: (target, text) => { target.text = text; },
    patchProp: (target, key, old, value) => { target.props[key] = value; },
    insert(child, parent, anchor = null) {
      remove(child);
      parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, child);
      child.parent = parent;
    },
    remove, parentNode: child => child.parent,
    nextSibling: child => child.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
  });
}

test('one Vue outlet mounts either implementation, retains the search, and restores nested content after full-page recovery', async () => {
  const renderer = testRenderer();
  const pages = createPageRegistry(); pages.register(define(all));
  const query = ref(''), playing = ref('Song A');
  const disposals = [];
  let failWhole;
  const songs = ['Song A', 'Song B'];
  const Cards = defineComponent({ props: ['tracks'], setup(props) {
    onUnmounted(() => disposals.push('cards'));
    return () => h('article', { id: 'cards' }, props.tracks.join(', '));
  } });
  const Whole = defineComponent({ emits: ['failed'], setup(_, { emit }) {
    failWhole = () => emit('failed', 'test');
    return () => h('article', { id: 'whole' }, 'whole');
  } });
  const OriginalList = defineComponent({ props: ['tracks'], setup(props) {
    onUnmounted(() => disposals.push('list'));
    return () => h('article', { id: 'list' }, props.tracks.join(', '));
  } });
  const app = renderer.createApp({
    setup: () => () => {
      const tracks = songs.filter(song => song.includes(query.value));
      const bindings = { tracks };
      return h('main', [
        h(ReplacementOutlet, { pages, address: all }, { default: () => [
          h('input', { id: 'search', onInput: value => { query.value = value; } }),
          h(ReplacementOutlet, { pages, address: listTarget, bindings }, {
            default: () => h(OriginalList, bindings),
          }),
        ] }),
        h('output', { id: 'playing' }, playing.value),
      ]);
    },
  });
  const root = node('root');
  const find = (id, parent = root) => parent.props.id === id ? parent : parent.children.map(child => find(id, child)).find(Boolean);
  app.mount(root);
  try {
    const search = find('search');
    const stopCards = pages.registerReplacement({ target: listTarget, id: 'cards', component: Cards });
    await nextTick();
    assert.equal(find('list'), undefined);
    assert.equal(find('search'), search);
    assert.deepEqual(disposals, ['list']);
    search.props.onInput('Song B'); await nextTick();
    assert.equal(find('cards').text, 'Song B');
    const stopWhole = pages.registerReplacement({ target: all, id: 'whole', component: Whole });
    await nextTick();
    assert.ok(find('whole'));
    assert.equal(find('cards'), undefined);
    assert.equal(find('search'), undefined);
    assert.deepEqual(disposals, ['list', 'cards']);
    const warn = console.warn;
    try { console.warn = () => {}; failWhole(); await nextTick(); } finally { console.warn = warn; }
    assert.equal(find('cards').text, 'Song B');
    assert.equal(find('playing').text, 'Song A');
    stopWhole(); stopCards(); await nextTick();
    assert.ok(find('search')); assert.equal(find('list').text, 'Song B');
  } finally { app.unmount(); }
});

test('main page mounting keeps routing intact and lazily replaces built-in and package pages', async () => {
  const slotRegistry = createSlotRegistry();
  const pages = createPageRegistry();
  const renderer = testRenderer();
  const selected = ref('page.downloads');
  let native = 0, plugin = 0;
  const outlet = (id, mount) => defineComponent({ setup() {
    mount();
    return () => h('article', id);
  } });
  const Shell = defineComponent({ setup() {
    const Page = usePageSlotOutlet(pages, 'main.page');
    return () => h('main', [h('aside', 'navigation'), h(SlotOutlet, { name: 'library.shell' }, {
      default: () => h(Page, { entryKey: selected.value }),
    })]);
  } });
  slotRegistry.register('root', { kind: 'single', component: Shell, children: { 'main.page': { kind: 'keyed' }, 'library.shell': { kind: 'single' } } });
  slotRegistry.register('library.shell', { kind: 'single', component: defineComponent({
    setup: (_, { slots }) => () => h('section', slots.default?.()),
  }) });
  const downloads = outlet('downloads-original', () => { native++; });
  pages.register(define('page.downloads'));
  slotRegistry.register('main.page', { kind: 'keyed', key: 'page.downloads', component: downloads });
  const pkg = 'package:org.example.page';
  const dropPackageIdentity = pages.register(define(pkg));
  slotRegistry.register('main.page', { kind: 'keyed', key: pkg, component: outlet('package-original', () => {}) });
  const mounted = node('root');
  const app = renderer.createApp(createSlotRoot(slotRegistry));
  const snapshot = (parent = mounted) => parent.text + parent.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    assert.equal(snapshot(), 'navigationdownloads-original');
    const replacement = outlet('replacement', () => { plugin++; });
    const stop = pages.registerReplacement({ target: 'page.downloads', id: 'generic', component: replacement });
    await nextTick();
    assert.equal(snapshot(), 'navigationreplacement');
    assert.equal(native, 1);
    assert.equal(selected.value, 'page.downloads');
    const address = 'package.org.example.page';
    pages.registerReplacement({ target: address, id: 'other', component: replacement });
    await nextTick();
    assert.equal(plugin, 1);
    selected.value = pkg; await nextTick();
    assert.equal(snapshot(), 'navigationreplacement');
    assert.equal(plugin, 2);
    dropPackageIdentity(); await nextTick();
    assert.equal(snapshot(), 'navigationpackage-original');
    selected.value = 'page.downloads'; stop(); await nextTick();
    assert.equal(snapshot(), 'navigationdownloads-original');
  } finally { app.unmount(); }
});

const homeSpec = { id: 'home', slot: homeLayoutAddress, kind: 'keyed', view: 'page', key: 'home', label: 'Home' };
const homeModule = { runtime: 'isolated-web', uiSlots: [homeSpec] };
function appFrame(Root, { ready = ref(true), hostSlots = [], setupRoot = () => {}, layers } = {}) {
  return defineComponent({ setup() {
    setupRoot();
    return () => h(Root, null, { default: ({ ContentLayout, DefaultLayout, HostLayerOutlet }) => {
      const content = h(ContentLayout, null, { default: () => h(DefaultLayout) });
      return layers ? layers(content) : [
        content,
        ...(ready.value ? hostSlots.map(name => h(HostLayerOutlet, { name })) : []),
      ];
    } });
  } });
}

test('lyrics controls and transport actions stay available without the default dock', async () => {
  const registry = createSlotRegistry(appHostSlots), pages = createPageRegistry();
  const lyricsOpen = ref(false), renderer = ref('classic');
  const Native = defineComponent({ setup: () => () => h('footer', [h(PlaybackControlsOutlet, { scene: 'dock' })]) });
  registry.register('root', { kind: 'single', component: Native });
  registry.register(playerControlsSlot, {
    kind: 'single', children: { 'player.actions': { kind: 'list' } },
    component: defineComponent({ props: ['scene'], setup: props => () => h('div', { 'data-scene': props.scene },
      [h(SlotOutlet, { name: 'player.actions', slotProps: { scene: props.scene } })]) }),
  });
  registry.register('player.actions', { kind: 'list', id: 'test-action', order: 1,
    component: defineComponent({ props: ['scene'], setup: props => () => h('button', props.scene) }) });
  registry.register('lyrics.page', {
    kind: 'single', component: defineComponent({ setup: () => () => lyricsOpen.value
      ? h('section', { 'data-renderer': renderer.value }, [h(PlaybackControlsOutlet, { scene: 'lyrics' })]) : null }),
  });
  const mounted = node('root');
  const app = testRenderer().createApp(appFrame(createUIRenderer(registry, pages).Root, { hostSlots: ['lyrics.page'] }));
  const find = (pred, value = mounted) => pred(value) ? value : value.children.map(child => find(pred, child)).find(Boolean);
  app.mount(mounted);
  try {
    assert.ok(find(el => el.props['data-scene'] === 'dock'));
    assert.equal(find(el => el.props['data-scene'] === 'lyrics'), undefined);
    const release = pages.registerReplacement({ target: homeLayoutAddress, id: 'third-party', component: { render: () => h('article', 'third-party home') } });
    await next();
    assert.ok(find(el => el.name === 'article'));
    assert.equal(find(el => el.props['data-scene'] === 'dock'), undefined);
    lyricsOpen.value = true; await nextTick();
    assert.ok(find(el => el.name === 'button' && el.text === 'lyrics'));
    renderer.value = 'external'; await nextTick();
    assert.ok(find(el => el.props['data-renderer'] === 'external'));
    assert.ok(find(el => el.name === 'button' && el.text === 'lyrics'));
    lyricsOpen.value = false; await nextTick();
    assert.equal(find(el => el.props['data-scene'] === 'lyrics'), undefined);
    release(); await next();
    assert.ok(find(el => el.name === 'button' && el.text === 'dock'));
  } finally { app.unmount(); }
});

test('home selection swaps only content while the native root and host services stay alive', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  const player = ref('Song A');
  const overlay = node('persistent-overlay');
  let fail, nativeMounts = 0, rootMounts = 0, pluginMounts = 0, changed;
  const Native = defineComponent({ setup() {
    nativeMounts++;
    return () => h('main', [h(SlotOutlet, { name: 'main.page', entryKey: 'package:org.example.shell' }), h('output', player.value), h(Teleport, { to: overlay }, [h('aside', 'native overlay')])]);
  } });
  const Page = defineComponent({ props: ['useAsInterface'], setup(props) {
    return () => h('button', { onClick: props.useAsInterface }, 'use new shell');
  } });
  const External = defineComponent({ emits: ['failed'], setup(_, { emit }) {
    pluginMounts++;
    fail = () => emit('failed', 'mock frame error');
    return () => h('main', [h('nav', 'plugin nav'), h('button', { onClick: () => { player.value = 'Song B'; } }, player.value), h(Teleport, { to: overlay }, [h('aside', 'external overlay')])]);
  } });
  registry.register('root', { kind: 'single', component: Native, children: { 'main.page': { kind: 'keyed' } } });
  const nativeOwner = registry.resolveRoot()[0].owner.token;
  const item = { manifest: { id: 'org.example.shell', name: 'Shell', dataVersion: 1, modules: [homeModule] },
    trust: 'untrusted', desired: 'enabled', dataVersion: 1, revision: 'one' };
  let packages = [item];
  const host = { list: async () => packages, report: error => { throw error; },
    subscribe: fn => { changed = fn; return () => {}; } };
  const catalog = createExternalPageCatalog(registry, {}, host, { page: Page, root: External }, undefined, pages);
  const mounted = node('root');
  const app = testRenderer().createApp(appFrame(createUIRenderer(registry, pages).Root, { setupRoot: () => { rootMounts++; } }));
  const snapshot = (parent = mounted) => parent.name === '#comment' ? '' : parent.text + parent.children.map(snapshot).join('');
  const button = (parent = mounted) => parent.name === 'button' ? parent : parent.children.map(button).find(Boolean);
  app.mount(mounted);
  try {
    await next();
    assert.equal(pluginMounts, 0);
    assert.equal(snapshot(), 'use new shellSong A');
    button().props.onClick(); await nextTick();
    assert.equal(snapshot(), '正在切换界面…');
    assert.equal(overlay.children.length, 0, 'old teleports must be gone before mounting the new shell');
    await next();
    assert.equal(snapshot(), 'plugin navSong A');
    assert.equal(overlay.children.filter(node => node.name === 'aside').length, 1);
    assert.equal(nativeMounts, 1);
    assert.equal(rootMounts, 1);
    assert.equal(registry.resolveRoot()[0].owner.token, nativeOwner);
    button().props.onClick(); await nextTick();
    assert.equal(snapshot(), 'plugin navSong B');
    const warn = console.warn;
    try { console.warn = () => {}; fail(); await next(); } finally { console.warn = warn; }
    assert.equal(snapshot(), 'use new shellSong B');
    button().props.onClick(); await nextTick();
    packages = [{ ...item, desired: 'disabled' }]; changed(); await next();
    assert.equal(snapshot(), 'Song B');
    assert.equal(pages.resolveReplacement(homeLayoutAddress), undefined);
    packages = [item]; changed(); await next();
    assert.equal(snapshot(), 'use new shellSong B');
    assert.equal(pages.resolveReplacement(homeLayoutAddress), undefined);
    button().props.onClick(); await next();
    assert.equal(snapshot(), 'plugin navSong B', 'same package can take over after re-enabling');
    assert.equal(overlay.children.filter(node => node.name === 'aside').length, 1);
  } finally { app.unmount(); catalog.dispose(); }
});

test('the ordinary page permission cannot replace the window from a manifest', () => {
  assert.equal(authorizedReplacementAddress({ slot: 'page.replacement', kind: 'keyed', view: 'page', key: homeLayoutAddress },
    [pageReplacementPermission]), undefined);
});

test('saved home, page and component choices restore independently across sessions', async () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const home = { manifest: { id: 'org.mono.folia-bravais', name: 'Folia', dataVersion: 1, modules: [homeModule] },
    trust: 'untrusted', desired: 'enabled', dataVersion: 1, revision: 'r1', grants: [] };
  const replacement = (id, slot) => ({
    ...home, manifest: { id, name: id, dataVersion: 1, modules: [{ id: 'page', runtime: 'isolated-web',
      uiSlots: [{ id: 'main', slot, kind: 'keyed', key: all, view: 'page' }] }] }, grants: [pageReplacementPermission],
  });
  const wall = replacement('wall', 'page.replacement');
  const cards = replacement('cards', 'page.replacement.track-list');
  function start(packages) {
    const pages = createPageRegistry(), registry = createSlotRegistry(), choices = createReplacementChoices(storage);
    const host = { choices, list: async () => packages, subscribe: () => () => {}, report: error => { throw error; } };
    registry.register('root', { kind: 'single', component: {}, children: {
      'main.page': { kind: 'keyed' }, 'plugins.shell-action': { kind: 'keyed' },
    } });
    pages.register(define(all));
    const catalog = createExternalPageCatalog(registry, {}, host, { page: {}, root: {}, shellAction: {} }, undefined, pages);
    const stop = createPackageSlotCatalog(registry, host, {}, undefined, undefined, {
      owner: pages.replacementOwner, subscribe: pages.subscribe,
      register: (target, item) => pages.registerReplacement({ target, id: item.manifest.id, component: {} }),
    });
    return { pages, choices, registry, stop() { stop(); catalog.dispose(); } };
  }
  let session = start([home, wall, cards]);
  try {
    await next();
    const root = session.registry.resolveRoot()[0];
    session.registry.resolve(root.owner, 'plugins.shell-action', {}, home.manifest.id)[0].bindings.useAsInterface();
    session.choices.set(all, 'mono');
    session.choices.set(listTarget, { pluginId: 'cards', slotId: 'main', moduleId: 'page' });
    await next();
    session.stop();

    session = start([{ ...home, revision: 'r2' }, wall, cards]);
    await next();
    assert.equal(session.pages.resolveReplacement(homeLayoutAddress)?.id, home.manifest.id);
    assert.equal(session.pages.resolveReplacement(all), undefined);
    assert.equal(session.pages.resolveReplacement(listTarget)?.id, 'cards');
    session.choices.set(homeLayoutAddress, 'mono');
    session.choices.set(all, { pluginId: 'wall', slotId: 'main', moduleId: 'page' });
    await next();
    assert.equal(session.pages.resolveReplacement(homeLayoutAddress), undefined);
    assert.equal(session.pages.resolveReplacement(all)?.id, 'wall');
    assert.equal(session.pages.resolveReplacement(listTarget)?.id, 'cards');
  } finally { session.stop(); }
});

test('plugin manager preview exposes the same explicitly selected full-window action', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  registry.register('root', { kind: 'single', component: {},
    children: { 'main.page': { kind: 'keyed' }, 'plugins.shell-action': { kind: 'keyed' } } });
  const id = 'org.mono.folia-bravais';
  const pkg = { manifest: { id, name: 'Bravais', dataVersion: 1, modules: [homeModule] },
    trust: 'untrusted', desired: 'enabled', dataVersion: 1, revision: 'r1' };
  const legacy = { ...pkg, manifest: { ...pkg.manifest, id: 'org.example.legacy', modules: [{ runtime: 'isolated-web' }] } };
  let packages = [pkg, legacy], refresh, called = [];
  const host = { list: async () => packages, report: error => { throw error; },
    subscribe: listener => { refresh = listener; return () => {}; } };
  const shellAction = defineComponent({ props: ['useAsInterface', 'prepare'], setup(props) {
    return () => h('button', { onClick: () => props.useAsInterface(props.prepare) });
  } });
  const catalog = createExternalPageCatalog(registry, {}, host, { page: {}, root: {}, shellAction }, undefined, pages);
  try {
    await next();
    const defaultRoot = registry.resolveRoot()[0];
    assert.equal(registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, legacy.manifest.id).length, 0, 'legacy preview cannot select home');
    assert.equal(pages.replacementOwner('shell.root'), undefined);
    assert.equal(authorizedReplacementAddress(homeSpec, [pageReplacementPermission]), undefined, 'declaration is not automatic selection');
    let releasePreview;
    const pending = new Promise(resolve => { releasePreview = resolve; });
    const action = registry.resolve(defaultRoot.owner, 'plugins.shell-action', { prepare: async () => {
      assert.equal(pages.resolveReplacement(homeLayoutAddress)?.id, id, 'register the replacement before retiring its launcher');
      called.push('closing preview');
      await pending;
      called.push('preview closed');
    } }, id)[0];
    assert.equal(action.component, shellAction);
    assert.equal(pages.resolveReplacement(homeLayoutAddress), undefined);
    const render = shellAction.setup(action.bindings);
    render().props.onClick();
    const replacement = pages.resolveReplacement(homeLayoutAddress);
    assert.equal(replacement?.id, id);
    const root = replacement.component.setup(null, { attrs: {} })();
    assert.deepEqual(called, ['closing preview']);
    const handoff = root.props.handoff;
    assert.ok(handoff instanceof Promise);
    releasePreview();
    await handoff;
    assert.deepEqual(called, ['closing preview', 'preview closed']);
    packages = [{ ...pkg, desired: 'disabled' }]; refresh(); await next();
    assert.equal(registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, id).length, 0);
    assert.throws(() => action.bindings.useAsInterface(), /插件版本或状态已变更/);
    assert.equal(pages.resolveReplacement(homeLayoutAddress), undefined);

    // Reinstalling exactly the same archive keeps the digest. Its old action
    // is nevertheless stale, and only the new preview may select the shell.
    packages = [{ ...pkg }]; refresh(); await next();
    const reinstalled = registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, id)[0];
    assert.throws(() => action.bindings.useAsInterface(), /插件版本或状态已变更/);
    reinstalled.bindings.useAsInterface();
    assert.equal(pages.resolveReplacement(homeLayoutAddress)?.id, id);

    // An upgrade invalidates the selected shell and the previous action.
    packages = [{ ...pkg, revision: 'r2' }]; refresh(); await next();
    assert.equal(pages.resolveReplacement(homeLayoutAddress), undefined);
    assert.throws(() => reinstalled.bindings.useAsInterface(), /插件版本或状态已变更/);
    const upgraded = registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, id)[0];
    upgraded.bindings.useAsInterface();
    const entry = pages.resolveReplacement(homeLayoutAddress);
    assert.equal(entry.component.setup(null, { attrs: {} })().props.expectedRevision, 'r2');
  } finally { catalog.dispose(); }
});

test('content chrome resolves native actions but does not own or duplicate host dialogs', async () => {
  const registry = createSlotRegistry(appHostSlots);
  const renderer = testRenderer();
  let originalMounts = 0;
  registry.register('root', { kind: 'single', component: defineComponent({ setup() { originalMounts++; return () => null; } }),
    children: { 'shell.content': { kind: 'single' }, 'shell.overlay': { kind: 'list' } } });
  const view = label => defineComponent({ setup: () => () => h('span', label) });
  registry.register('settings.page', { kind: 'single', component: view('settings') });
  registry.register('shell.window-controls', { kind: 'single', component: view('window') });
  registry.register('shell.content', { kind: 'single', component: view('content'), children: { 'main.page': { kind: 'keyed' } } });
  const remove = registry.register('main.page', { kind: 'keyed', key: 'page.ui-plugin-manager', component: view('plugins') });
  registry.register('shell.overlay', { kind: 'list', id: 'foreign-overlay', component: view('foreign') });
  registry.register('shell.dialogs', { kind: 'list', id: 'mono.playlist.add.dialog', component: view('add') });
  registry.register('shell.dialogs', { kind: 'list', id: 'mono.playlist.edit.dialog', component: view('edit') });
  registry.register('shell.dialogs', { kind: 'list', id: 'mono.playlist.cover-crop.dialog', component: view('crop') });
  const wrapper = defineComponent({ setup() {
    const panels = useNativeWindowPanels(registry);
    assert.equal(panels.hasSettings.value, true);
    assert.equal(panels.hasPlaylistDialogs.value, true);
    assert.equal(panels.SettingsPanel, undefined);
    assert.equal(panels.LyricsPanel, undefined);
    assert.equal(panels.PlaylistDialogs, undefined);
    return () => h('main', [h(panels.PluginsPanel)]);
  } });
  const mount = node('root'), app = renderer.createApp(wrapper);
  const read = (n = mount) => n.text + n.children.map(read).join('');
  app.mount(mount);
  try {
    assert.equal(read(), 'plugins');
    assert.equal(originalMounts, 0);
    remove(); await nextTick();
    assert.equal(read(), '');
  } finally { app.unmount(); }
});

test('the host notification outlet stays mounted through any whole-window replacement', async () => {
  const registry = createSlotRegistry(appHostSlots), pages = createPageRegistry();
  const { Root } = createUIRenderer(registry, pages);
  const ready = ref(false);
  const notifications = createNotificationsService({ schedule: () => () => {} });
  let toastMounts = 0, toastUnmounts = 0;
  const Toast = defineComponent({ setup() {
    toastMounts++;
    const snapshot = ref(notifications.getSnapshot());
    const stop = notifications.subscribe(() => { snapshot.value = notifications.getSnapshot(); });
    onUnmounted(() => { toastUnmounts++; stop(); });
    return () => snapshot.value.message
      ? h('aside', { role: 'status' }, snapshot.value.message)
      : null;
  } });
  const Default = defineComponent({ setup: () => () => h('main', 'default shell') });
  registry.register('root', { kind: 'single', component: Default });
  const removeToast = registry.register('shell.notifications', { kind: 'list', id: 'mono.notifications', component: Toast });
  const mounted = node('root');
  const app = testRenderer().createApp(appFrame(Root, { ready, hostSlots: ['shell.notifications'] }));
  const snapshot = (parent = mounted) => parent.text + parent.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    assert.equal(toastMounts, 0);
    ready.value = true;
    notifications.showNotification({ message: 'default notification', type: 'success' });
    await nextTick();
    assert.equal(snapshot(), 'default shelldefault notification');
    for (const id of ['org.mono.folia-bravais', 'org.example.another-home']) {
      const remove = pages.registerReplacement({ target: homeLayoutAddress, id,
        component: defineComponent({ setup: () => () => h('main', id) }) });
      await nextTick();
      assert.ok(snapshot().endsWith('default notification'), 'notification survives the shell handoff');
      await next();
      assert.equal(toastMounts, 1);
      assert.equal(toastUnmounts, 0);
      assert.equal(snapshot(), id + 'default notification');
      notifications.showNotification({ message: 'new message while replaced', type: 'error' });
      await nextTick();
      assert.equal(snapshot(), id + 'new message while replaced');
      remove();
      await next();
      assert.equal(snapshot(), 'default shellnew message while replaced');
      notifications.close();
      await nextTick();
      assert.equal(snapshot(), 'default shell');
      notifications.showNotification({ message: 'default notification', type: 'success' });
      await nextTick();
    }
    removeToast();
    await nextTick();
    assert.equal(toastUnmounts, 1);
    assert.equal(snapshot(), 'default shell');
  } finally { app.unmount(); notifications.dispose(); }
});

test('native settings detail is a persistent sibling of the default shell and every replacement', async () => {
  const registry = createSlotRegistry(appHostSlots), pages = createPageRegistry();
  const { Root } = createUIRenderer(registry, pages);
  const detailOpen = ref(false);
  let detailMounts = 0, detailUnmounts = 0;
  const layout = label => defineComponent({ setup: () => () => h('main', label) });
  registry.register('root', {
    kind: 'single', component: layout('default shell'),
    children: { 'shell.overlay': { kind: 'list' } },
  });
  registry.register('shell.overlay', { kind: 'list', id: 'unrelated.overlay', component: layout('unrelated overlay') });
  registry.register('shell.settings-overlays', { kind: 'list', id: 'mono.settings-lyrics-ui.style', component: defineComponent({
    setup() {
      detailMounts++;
      onUnmounted(() => { detailUnmounts++; });
      return () => detailOpen.value ? h('aside', 'lyrics settings detail') : null;
    },
  }) });
  const mounted = node('root');
  const app = testRenderer().createApp(appFrame(Root, { hostSlots: ['shell.settings-overlays'] }));
  const snapshot = (parent = mounted) => parent.text + parent.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    assert.equal(snapshot(), 'default shell');
    detailOpen.value = true; await nextTick();
    assert.equal(snapshot(), 'default shelllyrics settings detail');
    detailOpen.value = false; await nextTick();
    for (const id of ['org.mono.folia-bravais', 'org.example.another-layout']) {
      const remove = pages.registerReplacement({ target: homeLayoutAddress, id, component: layout(id) });
      await next();
      assert.equal(snapshot(), id);
      detailOpen.value = true; await nextTick();
      assert.equal(snapshot(), id + 'lyrics settings detail');
      detailOpen.value = false; await nextTick();
      assert.equal(snapshot(), id);
      remove(); await next();
    }
    assert.equal(snapshot(), 'default shell');
    assert.equal(detailMounts, 1);
    assert.equal(detailUnmounts, 0);
  } finally { app.unmount(); }
});


test('background, lyrics and dialog layers stay mounted above a repeatedly replaced content outlet', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  const { Root } = createUIRenderer(registry, pages);
  const counts = { background: 0, lyrics: 0, dialogs: 0 };
  const layer = id => defineComponent({ setup() {
    counts[id]++;
    return () => h('aside', id);
  } });
  const background = layer('background'), lyrics = layer('lyrics'), dialogs = layer('dialogs');
  registry.register('root', { kind: 'single', component: defineComponent({ setup: () => () => h('section', 'default') }) });
  const mounted = node('root'), app = testRenderer().createApp(appFrame(Root, {
    layers: content => h('main', [h(background), content, h(lyrics), h(dialogs)]),
  }));
  const snapshot = (p = mounted) => p.text + p.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    for (const id of ['Folia', 'another-home']) {
      const remove = pages.registerReplacement({ target: homeLayoutAddress, id,
        component: defineComponent({ setup: () => () => h('section', id) }) });
      await next();
      assert.equal(snapshot(), 'background' + id + 'lyricsdialogs');
      remove(); await next();
      assert.equal(snapshot(), 'backgrounddefaultlyricsdialogs');
    }
    assert.deepEqual(counts, { background: 1, lyrics: 1, dialogs: 1 });
  } finally { app.unmount(); }
});

test('the real App template compiles every host outlet as a scoped dynamic component', async () => {
  const filename = 'App.vue';
  const source = await readFile(new URL('../../App.vue', import.meta.url), 'utf8');
  const { descriptor } = parse(source, { filename });
  const result = compileTemplate({ source: descriptor.template.content, filename, id: 'app-host-outlet-test' });
  assert.deepEqual(result.errors, []);
  assert.doesNotMatch(result.code, /resolveComponent\("HostLayerOutlet"\)/);
  assert.equal((result.code.match(/resolveDynamicComponent\(HostLayerOutlet\)/g) ?? []).length, 8);
});

test('App.vue owns all five sibling layers; ShellLayout.vue owns only default content regions', async () => {
  const parseFile = async path => {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    const { descriptor, errors } = parse(source);
    assert.deepEqual(errors, []);
    return descriptor.template.ast;
  };
  const app = await parseFile('../../App.vue');
  const shell = await parseFile('../ui-layout/ShellLayout.vue');
  const named = node => node.props?.find(prop => prop.name === 'data-mono-layer')?.value?.content;
  function find(node) {
    if (node.tag === 'main' && node.props?.some(p => p.name === 'class' && p.value?.content === 'mono-window')) return node;
    return Array.isArray(node.children) ? node.children.map(find).find(Boolean) : undefined;
  }
  const host = find(app);
  assert.ok(host, 'the five host layers must be positioned in App.vue');
  assert.deepEqual(host.children.map(named).filter(Boolean), ['background', 'content', 'lyrics', 'dialogs', 'notifications']);
  const content = host.children.find(node => named(node) === 'content');
  assert.ok(content.children.some(node => node.props?.some(p => p.exp?.content === 'ContentLayout')));
  assert.deepEqual(shell.children.filter(node => node.tag).map(node => [
    node.tag, node.props.find(prop => prop.name === 'class')?.value?.content,
  ]), [['aside', 'app-shell-menu'], ['section', 'app-shell-content'], ['section', 'app-shell-dock']]);
  assert.equal(shell.children.some(named), false);
});

test('plugin previews and details use the same back bar above scrolling content', async () => {
  const read = name => readFile(new URL('../plugin-manager-ui/components/' + name + '.vue', import.meta.url), 'utf8');
  const [manager, detail, back] = await Promise.all(['PluginHostManager', 'PluginDetailLayout', 'PluginBackBar'].map(read));
  assert.match(manager, /<PluginBackBar[^>]*@back="closePage"[^>]*\/>\s*<div class="package-page-scroll">/);
  assert.match(detail, /<PluginBackBar[^>]*\/>\s*<header class="plugin-detail-header">/);
  assert.match(back, /<button[^>]*type="button"[^>]*@click="emit\('back'\)">/);
  assert.doesNotMatch(manager, /package-page-close|desktopCloseLayer|plugin-title-gutter/);
});

test('the manager can open standalone previews, with no legacy home format', () => {
  const preview = spec => ({ modules: [{ runtime: 'isolated-web', uiSlots: spec ? [spec] : [] }] });
  assert.equal(hasStandalonePluginPage(preview({ ...homeSpec, slot: 'shell.root' })), false);
  assert.equal(hasStandalonePluginPage(preview({ ...homeSpec, key: 'not-home' })), false);
  assert.equal(hasStandalonePluginPage(preview()), true);
  assert.equal(hasStandalonePluginPage(preview({ ...homeSpec, slot: 'main.page', key: 'example' })), true);
});

test('App-owned lyrics background mounts inside lyrics under the App owner, even with no default layout', async () => {
  const registry = createSlotRegistry(appHostSlots), pages = createPageRegistry();
  const { Root } = createUIRenderer(registry, pages);
  const appOwner = applicationSlotOwner(registry);
  let backgroundMounts = 0, backgroundOwner;
  const Background = defineComponent({ props: ['coverUrl'], setup(props) {
    backgroundMounts++;
    return () => h('div', 'background:' + props.coverUrl);
  } });
  registry.register(lyricsHostBackgroundSlot, { kind: 'single', component: Background });
  backgroundOwner = registry.resolve(appOwner, lyricsHostBackgroundSlot)[0].owner;
  const Lyrics = defineComponent({ setup: () => () => h('section', [
    h('p', 'lyrics'),
    h(LyricsHostBackgroundOutlet, { coverUrl: 'active-cover' }),
  ]) });
  registry.register('lyrics.page', { kind: 'single', component: Lyrics });
  const lyricsOwner = registry.resolve(appOwner, 'lyrics.page')[0].owner;
  const releaseDefault = registry.register('root', { kind: 'single', component: defineComponent({ setup: () => () => h('div', 'default') }),
    children: { 'shell.overlay': { kind: 'list' } } });
  const layoutOwner = registry.resolveRoot()[0].owner;
  const denied = { message: /Slot rendering is not authorized/ };
  assert.throws(() => registry.resolve(lyricsOwner, lyricsHostBackgroundSlot), denied);
  assert.throws(() => registry.resolve(layoutOwner, 'lyrics.page'), denied);
  assert.throws(() => registry.resolve(backgroundOwner, 'lyrics.page'), denied);
  assert.throws(() => registry.resolve(appOwner, 'shell.overlay'), denied);
  assert.throws(() => registry.resolve(undefined, 'root'), denied);
  registry.register('shell.overlay', { kind: 'list', id: 'page-only', component: defineComponent({ setup: () => () => h('div', 'must not render') }) });
  const m = node('root'), app = testRenderer().createApp(appFrame(Root, { hostSlots: ['lyrics.page', 'shell.overlay'] }));
  const value = (n = m) => n.text + n.children.map(value).join('');
  app.mount(m);
  try {
    assert.equal(value(), 'defaultlyricsbackground:active-cover');
    const releaseHome = pages.registerReplacement({ target: homeLayoutAddress, id: 'new-home',
      component: defineComponent({ setup: () => () => h('div', 'Folia') }) });
    releaseDefault();
    await next();
    assert.equal(value(), 'Folialyricsbackground:active-cover');
    assert.equal(backgroundMounts, 1);
    releaseHome();
    await next();
    assert.equal(value(), 'lyricsbackground:active-cover');
    assert.equal(registry.resolve(appOwner, lyricsHostBackgroundSlot)[0].owner, backgroundOwner);
  } finally { app.unmount(); registry.dispose(); }
});

test('playlist dialogs paint add, create, then crop regardless of registration order', async () => {
  const names = ['add-dialog', 'edit-dialog', 'cover-crop'];
  const registry = createSlotRegistry(appHostSlots);
  try {
    for (const folder of ['edit-dialog', 'cover-crop', 'add-dialog']) {
      const source = await readFile(new URL('../playlist/' + folder + '/index.ts', import.meta.url), 'utf8');
      const registration = source.match(/whenDeclared\('shell\.dialogs'.*?order:\s*(\d+)/);
      assert.ok(registration, folder + ' must register in the public dialog layer');
      registry.register('shell.dialogs', { kind: 'list', id: folder, order: Number(registration[1]), component: {} });
    }
    assert.deepEqual(registry.resolve(applicationSlotOwner(registry), 'shell.dialogs').map(({ id }) => id), names);
  } finally { registry.dispose(); }
});


test('independent switch service can activate a plugin with one page and a runtime menu module', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  registry.register('root', { kind:'single', component:{}, children:{
    'main.page':{kind:'keyed'}, 'plugins.shell-action':{kind:'keyed'},
  } });
  const id='org.test.runtime-home';
  const item={ manifest:{ id, name:'Runtime Home', dataVersion:1,
    modules:[homeModule,{id:'card-menu',runtime:'node'}] },
    trust:'untrusted',desired:'enabled',dataVersion:1,revision:'r2' };
  const choices=createReplacementChoices();
  const catalog=createExternalPageCatalog(registry, {}, {
    list:async()=>[item],choices,subscribe:()=>()=>{},report:error=>{throw error;},
  },{page:{},root:{}},undefined,pages);
  try {
    await next();
    assert.equal(registry.resolve(registry.resolveRoot()[0].owner,'plugins.shell-action',{},id).length,0);
    await assert.rejects(catalog.switchInterface({pluginId:id,revision:'r1',slotId:homeSpec.id}));
    await assert.rejects(catalog.switchInterface({pluginId:id,revision:'r2',slotId:'wrong'}));
    assert.equal(choices.get(homeLayoutAddress),undefined);
    await catalog.switchInterface({pluginId:id,revision:'r2',slotId:homeSpec.id});
    assert.deepEqual(choices.get(homeLayoutAddress),{pluginId:id,slotId:homeSpec.id});
    assert.equal(pages.resolveReplacement(homeLayoutAddress)?.id,id);
  } finally { catalog.dispose(); }
});


test('restore default ignores stale cards and does not depend on the selected plugin runtime', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry(), choices = createReplacementChoices();
  const catalog = createExternalPageCatalog(registry, {}, {
    list: async () => [], choices, subscribe: () => () => {}, report: error => { throw error; },
  }, { page: {}, root: {} }, undefined, pages);
  try {
    await next();
    assert.equal(catalog.restoreDefaultInterface('old-home'), false);
    choices.set(homeLayoutAddress, { pluginId: 'current-home', slotId: 'home' });
    choices.set(listTarget, { pluginId: 'track-list-plugin', slotId: 'track-list' });
    assert.equal(catalog.restoreDefaultInterface('old-home'), false);
    assert.equal(choices.get(homeLayoutAddress).pluginId, 'current-home');
    assert.equal(catalog.restoreDefaultInterface('current-home'), true);
    assert.equal(choices.get(homeLayoutAddress), 'mono');
    assert.equal(choices.get(listTarget).pluginId, 'track-list-plugin');
    assert.equal(catalog.restoreDefaultInterface('current-home'), false);
  } finally { catalog.dispose(); }
});
