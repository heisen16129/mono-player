import { defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, type PropType, type ShallowRef } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type { ConfigValues } from '../../../src/mono-web/contracts/src/config';
import type { ClientHomepageActions } from '../../../src/mono-web/contracts/src/client-homepage';
import type { LibraryTrack } from '../../../src/mono-web/contracts/src/library';
import { registerSettingsTab } from '../../../src/mono-web/src/plugins/ui-settings/registerTab';
import type {} from '../../../src/mono-web/src/plugins/navigation';
import type {} from '../../../src/mono-web/src/plugins/ui-slots';
import type {} from '../../../src/mono-web/src/plugins/connection/service';
import type {} from '../../../src/mono-web/src/plugins/remote-client/gateway';
import type {} from '../../../src/mono-web/src/plugins/lyrics-page-ui';
import type {} from '../../../src/mono-web/src/plugins/notifications';
import type {} from '../../../src/mono-web/src/plugins/file-operations-service';
import type {} from '../../../src/mono-web/src/plugins/playback';
import type {} from '../../../src/mono-web/src/plugins/library';
import { createWallScope } from './wallScope';
import { mountWall, template, stylesheet } from './generated-wall.mjs';
import WallPreferences from './WallPreferences.vue';
import { registerHomepageAction } from './homepage';

export { shortcuts } from './homepage';

const id = 'org.mono.folia-bravais';
const route = 'package:' + id;
type OpenManager = () => Promise<void> | void;
type Snapshot = { revision: number; packageRevision: string; value: object; valid: boolean };

function mount(ctx: Context, el: HTMLElement, preview: ShallowRef<Partial<ConfigValues>>, openManager?: OpenManager, wholeWindow = false) {
  const shadow = el.attachShadow({ mode: 'open' });
  const styles = el.ownerDocument.createElement('style');
  styles.textContent = stylesheet;
  const body = el.ownerDocument.createElement('section');
  body.className = 'folia-body';
  body.innerHTML = template;
  shadow.append(styles, body);
  const scope = createWallScope(shadow, body);
  const navigation = ctx.get('mono.navigation')!;
  const connection = ctx.get('mono.connection')!;
  const gateway = ctx.get('mono.remote-client')!;
  const presentation = () => ctx.get('mono.lyrics-page-ui.presentation');
  const layers = () => ctx.get('mono.lyrics-page-ui.layers');
  const backdropOwner = Symbol('folia.background');
  const lifetime = new AbortController();
  let clearTransitions: (() => void) | undefined;
  let stopPreview: (() => void) | undefined;
  const unavailable = () => Object.assign(Error('此功能在当前界面不可用'), { code: 'NOT_FOUND' });
  const close = () => {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    stopPreview?.();
    clearTransitions?.();
    layers()?.closeBackground(backdropOwner);
    scope.dispose();
  };
  const files = ctx.get('mono.file-operations-ui');
  const currentPlayback = ctx.get('mono.playback')?.current;
  const libraryState = ctx.get('mono.library')?.state;
  let indexedTracks: readonly LibraryTrack[] | undefined;
  let tracksById = new Map<number, LibraryTrack>();
  const client = {
    libraryTrack(id: number) {
      const tracks = libraryState?.getSnapshot().tracks;
      if (tracks !== indexedTracks) {
        indexedTracks = tracks;
        tracksById = new Map(tracks?.map(track => [track.id, track]));
      }
      return tracksById.get(id);
    },
    watchLibrary(listener: () => void) { return libraryState?.subscribe(listener); },
    currentTrack() { return currentPlayback?.getSnapshot().track; },
    watchCurrentLyrics(listener: () => void) {
      let path: string | undefined, lyrics: unknown;
      const check = () => {
        const track = currentPlayback?.getSnapshot().track;
        const nextLyrics = track?.associatedLyrics ?? track?.lyrics;
        if (path === track?.path && lyrics === nextLyrics) return;
        path = track?.path; lyrics = nextLyrics;
        if (!lifetime.signal.aborted) listener();
      };
      const stop = currentPlayback?.subscribe(check);
      check();
      return () => stop?.();
    },
    canSelectFolder: Boolean(files),
    async importFolder(startScan: (directoryId: string) => Promise<unknown>) {
      if (!files || lifetime.signal.aborted) throw unavailable();
      const entries = await files.selectFolders({ title: '选择要导入的音乐文件夹', multiple: false, signal: lifetime.signal });
      try {
        const entry = entries?.[0];
        if (entry?.kind === 'directory' && !lifetime.signal.aborted) await startScan(entry.id);
      } finally {
        await Promise.all((entries ?? []).map(entry => files.releaseEntry(entry.id).catch(() => {})));
      }
    },
    async request(method: string, params: any) {
      if (lifetime.signal.aborted) throw unavailable();
      switch (method) {
        case 'config.get': return connection.request<Snapshot>(method, {}, { signal:lifetime.signal });
        case 'config.set': return connection.request<Snapshot>(method, params, { signal:lifetime.signal });
        case 'page.settings.entry': return true;
        case 'page.settings.open': navigation.open('settings.page'); return null;
        case 'page.lyrics.available': return !!layers();
        case 'page.lyrics.open': {
          const provider = layers();
          if (!provider) throw unavailable();
          provider.open({ ...params, owner: backdropOwner });
          return null;
        }
        case 'page.lyrics.background.close': layers()?.closeBackground(backdropOwner); return null;
        case 'page.lyrics.transition.register':
          if (wholeWindow) { clearTransitions?.(); clearTransitions = presentation()?.useHomeTransitions(params); }
          return null;
        default: throw unavailable();
      }
    },
    async subscribe(topic: string, listener: (snapshot: Snapshot) => void) {
      if (topic !== 'config.changed') throw unavailable();
      if (!connection.watchOwnConfig) throw unavailable();
      let active = true, reading = true, dirty = false, revision = -1;
      const read = () => client.request('config.get', {}) as Promise<Snapshot>;
      const flush = () => {
        if (!active || lifetime.signal.aborted || reading || !dirty) return;
        dirty = false; reading = true;
        void read().then(value => {
          if (active && !lifetime.signal.aborted && value.revision > revision) {
            revision = value.revision; listener(value);
          }
        }).catch(() => {}).finally(() => { reading = false; flush(); });
      };
      const stop = await connection.watchOwnConfig(() => { dirty = true; flush(); });
      const close = () => {
        if (!active) return;
        active = false;
        lifetime.signal.removeEventListener('abort', close);
        stop();
      };
      try {
        lifetime.signal.throwIfAborted();
        lifetime.signal.addEventListener('abort', close, { once: true });
        const initial = await read();
        revision = initial.revision; reading = false; flush();
        return { initial, async close() { close(); } };
      } catch (error) { close(); throw error; }
    },
    close,
  };
  const directory = {
    async resolve(service: string) {
      // These two UI commands are local Cordis services, not isolated-page RPC.
      if (service === 'mono.notifications') {
        return { descriptor: { methods: { showNotification: true } }, async close() {},
          async call(_method: string, args: { message: string; type: 'error' | 'info' | 'success' }) {
            const notifications = ctx.get('mono.notifications');
            if (!notifications) throw unavailable();
            notifications.showNotification(args);
          } };
      }
      if (service === 'mono.plugin-manager.web.service') {
        return { descriptor: { methods: { open: true } }, async close() {},
          async call() { if (openManager) await openManager(); else navigation.open('page.ui-plugin-manager'); } };
      }
      return gateway.resolve(service, { signal: lifetime.signal });
    },
  };
  let controller: { dispose(): void; previewSettings(values: Partial<ConfigValues>): void };
  try {
    controller = mountWall(scope, client, directory);
    stopPreview = watch(preview, values => controller.previewSettings(values), { immediate: true });
  }
  catch (error) { close(); throw error; }
  return () => { try { controller.dispose(); } finally { close(); shadow.replaceChildren(); } };
}

export function apply(ctx: Context, homepage: ClientHomepageActions) {
  const navigation = ctx.get('mono.navigation')!;
  const slots = ctx.get('mono.slots')!;
  const connection = ctx.get('mono.connection')!;
  const preview = shallowRef<Partial<ConfigValues>>({});
  const Preferences = defineComponent({
    setup: () => () => h(WallPreferences, {
      connection,
      preview(key, value) {
        const next = { ...preview.value };
        if (value === undefined) delete next[key];
        else next[key] = value;
        preview.value = next;
      },
    }),
  });
  registerSettingsTab(ctx, { id: 'folia', label: 'Folia', englishLabel: 'Folia', order: 0 }, Preferences);
  const View = defineComponent({
    props: { openManager: Function as PropType<OpenManager>, wholeWindow: Boolean },
    emits: ['failed'],
    setup(props, { emit }) {
      const root = ref<HTMLElement>();
      let dispose: (() => void) | undefined;
      const retire = () => { dispose?.(); dispose = undefined; };
      onMounted(() => {
        try { dispose = mount(ctx, root.value!, preview, props.openManager, props.wholeWindow); }
        catch (error) { emit('failed', error); }
      });
      onBeforeUnmount(retire);
      const release = ctx.effect(() => retire);
      onBeforeUnmount(() => { void release(); });
      return () => h('div', { ref: root, class: 'mono-folia-bravais', style: {
        position: 'relative', width: '100%', height: '100%', minHeight: '0', overflow: 'hidden',
        contain: 'layout paint size', isolation: 'isolate', transform: 'translateZ(0)',
      } });
    },
  });
  const open = () => navigation.open(route);
  ctx.provide(id + '.page', { open, homeComponent: View });
  registerHomepageAction(ctx, homepage);
  ctx.effect(() => ctx.get('mono.pages')!.register({ key: route, resolve: (_context, props) => ({ key: route, props }) }));
  ctx.effect(() => slots.whenDeclared('main.page', target => target.register({ kind: 'keyed', key: route, component: View })));
}
