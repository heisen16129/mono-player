import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const vueUrl = pathToFileURL(createRequire(import.meta.url).resolve('vue/dist/vue.cjs.js')).href;
const { createRenderer, defineComponent, h, nextTick, onUnmounted, ref, Teleport, provide } = await import(vueUrl);
async function moduleUrl(relative, dependencies = {}) {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript,' + encodeURIComponent(outputText.replace(/from ['"]([^'"]+)['"]/g,
    (match, key) => dependencies[key] ? 'from ' + JSON.stringify(dependencies[key]) : match));
}
const addresses = await moduleUrl('./replacementAddress.ts');
const { createPageRegistry } = await import(await moduleUrl('./pages.ts', { './replacementAddress': addresses }));
const bridge = await moduleUrl('../../plugin-host/pages/trackPage.ts');
const { trackPagePermissions } = await import(bridge);
const { authorizedReplacementAddress, pageReplacementPermission, windowShellAddress } = await import(addresses);
const outletUrl = await moduleUrl('./ReplacementOutlet.ts', { vue: vueUrl });
const { default: ReplacementOutlet } = await import(outletUrl);
const { createSlotRegistry } = await import(await moduleUrl('./registry.ts'));
const windowAnchorUrl = await moduleUrl('../content/external-pages/windowSlotAnchor.ts');
const backgroundUrl = await moduleUrl('../lyrics-background/outlet.ts', { vue: vueUrl });
const { LyricsHostBackgroundOutlet, lyricsHostBackgroundOutletKey, lyricsHostBackgroundSlot } = await import(backgroundUrl);
const rendererUrl = await moduleUrl('./renderer.ts', { vue: vueUrl, './ReplacementOutlet': outletUrl, '../lyrics-background/outlet': backgroundUrl,
  './replacementAddress': addresses, '../content/external-pages/windowSlotAnchor': windowAnchorUrl });
const { createNotificationsService } = await import(await moduleUrl('../notifications/model.ts'));
const { createSlotRoot, createUIRenderer, SlotOutlet, useNativeWindowPanels } = await import(rendererUrl);
const { createExternalPageCatalog } = await import(await moduleUrl('../content/external-pages/catalog.ts', { vue: vueUrl, '../../ui-slots/replacementAddress': addresses }));
const { usePageSlotOutlet } = await import(await moduleUrl('./PageSlotOutlet.ts', {
  vue: vueUrl, './renderer': rendererUrl, './replacementAddress': addresses,
  './ReplacementOutlet': await moduleUrl('./ReplacementOutlet.ts', { vue: vueUrl }),
}));
const { createPackageSlotCatalog } = await import(await moduleUrl('../content/packageSlotCatalog.ts', {
  '../../plugin-host/pages/trackPage': bridge, '../ui-slots/replacementAddress': addresses,
}));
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
    return () => h('main', [h('aside', 'navigation'), h(Page, { entryKey: selected.value })]);
  } });
  slotRegistry.register('root', { kind: 'single', component: Shell, children: { 'main.page': { kind: 'keyed' } } });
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

test('whole-window selection uses the same outlet and restores without replacing host services', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  const player = ref('Song A');
  const overlay = node('persistent-overlay');
  let fail, nativeMounts = 0, pluginMounts = 0, changed;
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
  const item = { manifest: { id: 'org.example.shell', name: 'Shell', dataVersion: 1, modules: [{ runtime: 'isolated-web' }] },
    trust: 'untrusted', desired: 'enabled', dataVersion: 1, revision: 'one' };
  let packages = [item];
  const host = { list: async () => packages, report: error => { throw error; },
    subscribe: fn => { changed = fn; return () => {}; } };
  const catalog = createExternalPageCatalog(registry, {}, host, { page: Page, root: External }, undefined, pages);
  const mounted = node('root');
  const app = testRenderer().createApp(createUIRenderer(registry, pages).Root);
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
    assert.equal(registry.resolveRoot()[0].owner.token, nativeOwner);
    button().props.onClick(); await nextTick();
    assert.equal(snapshot(), 'plugin navSong B');
    const warn = console.warn;
    try { console.warn = () => {}; fail(); await next(); } finally { console.warn = warn; }
    assert.equal(snapshot(), 'use new shellSong B');
    button().props.onClick(); await nextTick();
    packages = [{ ...item, desired: 'disabled' }]; changed(); await next();
    assert.equal(snapshot(), 'Song B');
    assert.equal(pages.resolveReplacement(windowShellAddress), undefined);
    packages = [item]; changed(); await next();
    assert.equal(snapshot(), 'use new shellSong B');
    assert.equal(pages.resolveReplacement(windowShellAddress), undefined);
    button().props.onClick(); await next();
    assert.equal(snapshot(), 'plugin navSong B', 'same package can take over after re-enabling');
    assert.equal(overlay.children.filter(node => node.name === 'aside').length, 1);
  } finally { app.unmount(); catalog.dispose(); }
});

test('the ordinary page permission cannot replace the window from a manifest', () => {
  assert.equal(authorizedReplacementAddress({ slot: 'page.replacement', kind: 'keyed', view: 'page', key: windowShellAddress },
    [pageReplacementPermission]), undefined);
});

test('plugin manager preview exposes the same explicitly selected full-window action', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  registry.register('root', { kind: 'single', component: {},
    children: { 'main.page': { kind: 'keyed' }, 'plugins.shell-action': { kind: 'keyed' } } });
  const id = 'org.mono.folia-bravais';
  const pkg = { manifest: { id, name: 'Bravais', dataVersion: 1, modules: [{ runtime: 'isolated-web' }] },
    trust: 'untrusted', desired: 'enabled', dataVersion: 1, revision: 'r1' };
  let packages = [pkg], refresh, called = [];
  const host = { list: async () => packages, report: error => { throw error; },
    subscribe: listener => { refresh = listener; return () => {}; } };
  const shellAction = defineComponent({ props: ['useAsInterface', 'prepare'], setup(props) {
    return () => h('button', { onClick: () => props.useAsInterface(props.prepare) });
  } });
  const catalog = createExternalPageCatalog(registry, {}, host, { page: {}, root: {}, shellAction }, undefined, pages);
  try {
    await next();
    const defaultRoot = registry.resolveRoot()[0];
    let releasePreview;
    const pending = new Promise(resolve => { releasePreview = resolve; });
    const action = registry.resolve(defaultRoot.owner, 'plugins.shell-action', { prepare: async () => {
      assert.equal(pages.resolveReplacement(windowShellAddress)?.id, id, 'register the replacement before retiring its launcher');
      called.push('closing preview');
      await pending;
      called.push('preview closed');
    } }, id)[0];
    assert.equal(action.component, shellAction);
    assert.equal(pages.resolveReplacement(windowShellAddress), undefined);
    const render = shellAction.setup(action.bindings);
    render().props.onClick();
    const replacement = pages.resolveReplacement(windowShellAddress);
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
    assert.equal(pages.resolveReplacement(windowShellAddress), undefined);

    // Reinstalling exactly the same archive keeps the digest. Its old action
    // is nevertheless stale, and only the new preview may select the shell.
    packages = [{ ...pkg }]; refresh(); await next();
    const reinstalled = registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, id)[0];
    assert.throws(() => action.bindings.useAsInterface(), /插件版本或状态已变更/);
    reinstalled.bindings.useAsInterface();
    assert.equal(pages.resolveReplacement(windowShellAddress)?.id, id);

    // An upgrade invalidates the selected shell and the previous action.
    packages = [{ ...pkg, revision: 'r2' }]; refresh(); await next();
    assert.equal(pages.resolveReplacement(windowShellAddress), undefined);
    assert.throws(() => reinstalled.bindings.useAsInterface(), /插件版本或状态已变更/);
    const upgraded = registry.resolve(defaultRoot.owner, 'plugins.shell-action', {}, id)[0];
    upgraded.bindings.useAsInterface();
    const entry = pages.resolveReplacement(windowShellAddress);
    assert.equal(entry.component.setup(null, { attrs: {} })().props.expectedRevision, 'r2');
  } finally { catalog.dispose(); }
});

test('replacement window can render the native settings, manager and window controls without mounting the original shell', async () => {
  const registry = createSlotRegistry();
  const renderer = testRenderer();
  let originalMounts = 0;
  registry.register('root', { kind: 'single', component: defineComponent({ setup() { originalMounts++; return () => null; } }),
    children: { 'settings.page': { kind: 'single' }, 'shell.content': { kind: 'single' }, 'shell.window-controls': { kind: 'single' }, 'shell.overlay': { kind: 'list' } } });
  const view = label => defineComponent({ setup: () => () => h('span', label) });
  registry.register('settings.page', { kind: 'single', component: view('settings') });
  registry.register('shell.window-controls', { kind: 'single', component: view('window') });
  registry.register('shell.content', { kind: 'single', component: view('content'), children: { 'main.page': { kind: 'keyed' } } });
  const remove = registry.register('main.page', { kind: 'keyed', key: 'page.ui-plugin-manager', component: view('plugins') });
  registry.register('shell.overlay', { kind: 'list', id: 'foreign-overlay', component: view('foreign') });
  registry.register('shell.overlay', { kind: 'list', id: 'mono.playlist.add.dialog', component: view('add') });
  registry.register('shell.overlay', { kind: 'list', id: 'mono.playlist.edit.dialog', component: view('edit') });
  registry.register('shell.overlay', { kind: 'list', id: 'mono.playlist.cover-crop.dialog', component: view('crop') });
  const wrapper = defineComponent({ setup() {
    const panels = useNativeWindowPanels(registry);
    return () => h('main', [h(panels.SettingsPanel), h(panels.PluginsPanel), h(panels.WindowControls), panels.hasPlaylistDialogs.value ? h(panels.PlaylistDialogs) : null]);
  } });
  const mount = node('root'), app = renderer.createApp(wrapper);
  const read = (n = mount) => n.text + n.children.map(read).join('');
  app.mount(mount);
  try {
    assert.equal(read(), 'settingspluginswindowaddeditcrop');
    assert.equal(originalMounts, 0);
    remove(); await nextTick();
    assert.equal(read(), 'settingswindowaddeditcrop');
  } finally { app.unmount(); }
});

test('the host notification outlet stays mounted through any whole-window replacement', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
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
  registry.register('root', { kind: 'single', component: Default, children: { 'shell.notifications': { kind: 'list' } } });
  const removeToast = registry.register('shell.notifications', { kind: 'list', id: 'mono.notifications', component: Toast });
  const mounted = node('root');
  const app = testRenderer().createApp(defineComponent({ setup: () => () => h(Root, { ready: ready.value }) }));
  const snapshot = (parent = mounted) => parent.text + parent.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    assert.equal(toastMounts, 0);
    ready.value = true;
    notifications.show('default notification', 'success');
    await nextTick();
    assert.equal(snapshot(), 'default shelldefault notification');
    for (const id of ['org.mono.folia-bravais', 'org.example.another-home']) {
      const remove = pages.registerReplacement({ target: windowShellAddress, id,
        component: defineComponent({ setup: () => () => h('main', id) }) });
      await nextTick();
      assert.ok(snapshot().endsWith('default notification'), 'notification survives the shell handoff');
      await next();
      assert.equal(toastMounts, 1);
      assert.equal(toastUnmounts, 0);
      assert.equal(snapshot(), id + 'default notification');
      notifications.show('new message while replaced', 'error');
      await nextTick();
      assert.equal(snapshot(), id + 'new message while replaced');
      remove();
      await next();
      assert.equal(snapshot(), 'default shellnew message while replaced');
      notifications.close();
      await nextTick();
      assert.equal(snapshot(), 'default shell');
      notifications.show('default notification', 'success');
      await nextTick();
    }
    removeToast();
    await nextTick();
    assert.equal(toastUnmounts, 1);
    assert.equal(snapshot(), 'default shell');
  } finally { app.unmount(); notifications.dispose(); }
});

test('native settings detail is a persistent sibling of the default shell and every replacement', async () => {
  const registry = createSlotRegistry(), pages = createPageRegistry();
  const { Root } = createUIRenderer(registry, pages);
  const detailOpen = ref(false);
  let detailMounts = 0, detailUnmounts = 0;
  const layout = label => defineComponent({ setup: () => () => h('main', label) });
  registry.register('root', {
    kind: 'single', component: layout('default shell'),
    children: { 'shell.settings-overlays': { kind: 'list' }, 'shell.overlay': { kind: 'list' } },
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
  const app = testRenderer().createApp(defineComponent({ setup: () => () => h(Root, { ready: true }) }));
  const snapshot = (parent = mounted) => parent.text + parent.children.map(snapshot).join('');
  app.mount(mounted);
  try {
    assert.equal(snapshot(), 'default shell');
    detailOpen.value = true; await nextTick();
    assert.equal(snapshot(), 'default shelllyrics settings detail');
    detailOpen.value = false; await nextTick();
    for (const id of ['org.mono.folia-bravais', 'org.example.another-layout']) {
      const remove = pages.registerReplacement({ target: windowShellAddress, id, component: layout(id) });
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

test('a replacement window routes native lyrics background props to the same Mono contribution as the default layout', async () => {
  const registry = createSlotRegistry();
  const Background = defineComponent({
    props: { setting: String, coverUrl: String, paused: Boolean },
    setup: props => () => h('aside', [props.setting, props.coverUrl, props.paused ? 'paused' : 'playing'].join(':')),
  });
  registry.register('root', { kind: 'single', component: defineComponent({ setup: () => () => null }),
    children: { [lyricsHostBackgroundSlot]: { kind: 'single' } } });
  registry.register(lyricsHostBackgroundSlot, { kind: 'single', component: Background });
  const input = ref({ setting: 'monet', coverUrl: 'cover-A', paused: false });
  const nativeShell = defineComponent({ setup() {
    const { LyricsBackgroundOutlet } = useNativeWindowPanels(registry);
    provide(lyricsHostBackgroundOutletKey, LyricsBackgroundOutlet);
    return () => h(LyricsHostBackgroundOutlet, input.value);
  } });
  const m = node('root'), app = testRenderer().createApp(nativeShell);
  const text = (p = m) => p.text + p.children.map(text).join('');
  app.mount(m);
  try {
    assert.equal(text(), 'monet:cover-A:playing');
    input.value = { setting: 'plugin', coverUrl: 'cover-B', paused: true };
    await nextTick();
    assert.equal(text(), 'plugin:cover-B:paused');
  } finally { app.unmount(); }
});
