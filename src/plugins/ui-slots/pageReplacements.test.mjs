import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

async function moduleUrl(relative, transform = s => s) {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return 'data:text/javascript,' + encodeURIComponent(transform(outputText));
}
const { createPageRegistry } = await import(await moduleUrl('./pages.ts'));
const bridge = await moduleUrl('../../plugin-host/pages/trackPage.ts');
const { trackPagePermissions } = await import(bridge);
const { createPackageSlotCatalog } = await import(await moduleUrl('../content/packageSlotCatalog.ts',
  source => source.replace(/from ['"][^'"]+\/trackPage['"]/, 'from ' + JSON.stringify(bridge))));
const all = 'page.all-songs', recent = 'page.recent-played';
const define = (key, open) => ({ key, replacement: open ? 'library-track-page' : undefined,
  matches: () => true, resolve: (_context, props) => ({ key, props }) });
const next = () => new Promise(resolve => setImmediate(resolve));

test('route owner opts in; the native route is still resolved and folder context stays native', () => {
  const pages = createPageRegistry();
  assert.throws(() => pages.registerTrackReplacement({ target: all, id: 'wall', component: {} }), /not open/);
  const close = pages.register(define(all, true));
  pages.register(define(recent, false));
  const remove = pages.registerTrackReplacement({ target: all, id: 'wall', component: {} });
  assert.equal(pages.select({}).key, all);
  assert.equal(pages.resolveTrackReplacement(all, true)?.id, 'wall');
  assert.equal(pages.resolveTrackReplacement(all, false), undefined);
  assert.throws(() => pages.registerTrackReplacement({ target: recent, id: 'wall', component: {} }), /not open/);
  assert.throws(() => pages.registerTrackReplacement({ target: all, id: 'other', component: {} }), /already registered/);
  const original = pages.resolveTrackReplacement(all, true);
  pages.rejectTrackReplacement(original);
  assert.equal(pages.resolveTrackReplacement(all, true), undefined);
  close();
  pages.register(define(all, true));
  pages.registerTrackReplacement({ target: all, id: 'fresh', component: {} });
  remove(); pages.rejectTrackReplacement(original);
  assert.equal(pages.resolveTrackReplacement(all, true)?.id, 'fresh');
});

test('catalog binds a package after its route opts in and handles a collision only on that route', async () => {
  const packagesFor = (id, key, grants = [...trackPagePermissions]) => ({
    manifest: { id, dataVersion: 1, modules: [{ id: 'page', runtime: 'isolated-web',
      uiSlots: [{ id: 'wall', slot: 'library.page-replacement', kind: 'keyed', view: 'page', key }] }] },
    trust: 'untrusted', desired: 'enabled', revision: id + '-rev', dataVersion: 1, grants,
  });
  const pages = createPageRegistry();
  const one = packagesFor('wall', all), two = packagesFor('recent-wall', recent);
  const denied = packagesFor('unauthorized', all, []);
  let list = [one, two, denied], initialReads = 0, changed;
  const host = { list: async () => { initialReads++; return list; }, subscribe: fn => { changed = fn; return () => {}; },
    report: error => { throw error; } };
  const stop = createPackageSlotCatalog({}, host, {}, undefined, undefined, {
    owner: pages.trackReplacementOwner, subscribe: pages.subscribeReplacementTargets,
    register: (target, entry) => pages.registerTrackReplacement({ target, id: entry.manifest.id, component: {} }),
  });
  try {
    await next();
    assert.equal(pages.resolveTrackReplacement(all, true), undefined);
    const release = pages.register(define(all, true));
    pages.register(define(recent, true));
    await next();
    assert.equal(initialReads, 1);
    assert.equal(pages.resolveTrackReplacement(all, true)?.id, 'wall');
    assert.equal(pages.resolveTrackReplacement(recent, true)?.id, 'recent-wall');
    list = [...list, packagesFor('other-wall', all)]; changed(); await next();
    assert.equal(pages.resolveTrackReplacement(all, true), undefined);
    assert.equal(pages.resolveTrackReplacement(recent, true)?.id, 'recent-wall');
    list = [one, two]; changed(); await next();
    const old = pages.resolveTrackReplacement(all, true);
    release(); pages.register(define(all, true)); await next();
    assert.equal(pages.resolveTrackReplacement(all, true)?.id, 'wall');
    assert.notEqual(pages.resolveTrackReplacement(all, true), old);
    list = [{ ...one, desired: 'disabled' }, two]; changed(); await next();
    assert.equal(pages.resolveTrackReplacement(all, true), undefined);
  } finally { stop(); }
});
