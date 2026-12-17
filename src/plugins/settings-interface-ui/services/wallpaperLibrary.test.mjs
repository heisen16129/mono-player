import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

async function load(path, requireModule) {
  const input = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(input, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(requireModule, module, module.exports);
  return module.exports;
}
const { createRemoteClient } = await load('../../remote-client/client.ts', id => {
  assert.equal(id, '../connection/client');
  return { HostCallError: Error };
});
const wallpaperLibrary = await load('./wallpaperLibrary.ts', id => { throw new Error(id); });
const namespace = 'mono.wallpaper-engine-host-service';
const noop = () => {};
const identity = value => value;
const mocks = {
  '../storage-files/vue': { withFileStorage: identity },
  'vue': { defineComponent: identity, h: noop, ref: value => ({ value }) },
  '../base-dialog/vue': { withBaseDialog: identity },
  '../remote-client/vue': { withPluginContext: identity },
  '../../composables/useArtworkResource': { withArtwork: identity },
  '../../composables/useBackgroundResource': { withBackgroundMedia: identity },
  '../../platform/backgroundMedia': { createBackgroundMedia: noop },
  '../default-cover/vue': { withDefaultCover: identity },
  '../ui-settings/registerTab': { registerSettingsTab: noop },
  '../ui-settings/model': { createSettingsTabs: () => ({ dispose: noop }) },
  './registerStyleTab': { registerLyricsStyleTab: noop, lyricsBackgroundCardSlots: [], lyricsBackgroundSectionSlots: {}, lyricsFontSlots: {} },
  '../content/packageSlotCatalog': {},
  '../content/external-pages/platform': {},
};
for (const [name, path] of [['interface', '../index.ts'], ['lyrics', '../../settings-lyrics-ui/index.ts']]) {
  test(name + ' settings mount only the wallpaper library listing method', async () => {
    const plugin = await load(path, id => {
      if (id.endsWith('.vue')) return { default: {} };
      if (id.endsWith('/wallpaperLibrary')) return wallpaperLibrary;
      if (id in mocks) return mocks[id];
      throw new Error('Unexpected import: ' + id);
    });
    const calls = [];
    const remote = createRemoteClient({
      async resolve(serviceId) {
        const methods = serviceId === namespace
          ? { listWallpaperEngineProjects: {}, openWallpaperEngineWebPreview: {} }
          : { read: {}, update: {} };
        return {
          descriptor: { serviceId, methods },
          async call(method, params) { calls.push([serviceId, method, params]); return {}; },
          async close() {},
        };
      },
    });
    await plugin.apply({ remote, effect: noop, provide: noop });
    await remote[namespace].listWallpaperEngineProjects({ manualRoot: null });
    assert.equal(remote[namespace].openWallpaperEngineWebPreview, undefined);
    assert.deepEqual(calls, [
      [namespace, 'listWallpaperEngineProjects', { manualRoot: null }],
    ]);
    await remote.$close();
  });
}
