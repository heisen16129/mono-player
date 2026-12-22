import type { RemoteContext } from '../../plugins/remote-client/service';
import type {} from '../../plugins/ui-layout';
import { reloadApplicationTree, retireEntry, type ReloadBridge, type ApplicationEntries } from './reload';
import { withStorageContext } from '../storage-context';
import { bindHmrHost, type HmrHost } from '../hmr-context';
import {observeApplicationServices,type ApplicationServices} from './services';
import {createRemoteSourcesPlugin} from '../../plugins/sources/remote';
import type {SourcesService} from '../../plugins/sources/types';
import type {DownloadService} from '../../plugins/downloads-ui/service/types';
import { BuiltinRuntime, BuiltinActivationError } from '../loader/runtime';
import { type Activation, type LifecycleBridge } from '../loader/types';
import { applicationPlugins } from '../../plugins/application';
import { listenForMainViewRequests } from './mainViewRequests';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import { createRemoteLocalLyricsPlugin } from '../../plugins/local-lyrics-service/remote';
import { createRemoteLyricsParserPlugin } from '../../plugins/lyrics-parser/remote';
import { createRemoteLibraryPlugin } from '../../plugins/library/remote';
import { createRemotePlaybackPlugin } from '../../plugins/playback/remote';
import type { PlaybackService } from '../../plugins/playback/types';
import type { LibraryService } from '../../plugins/library/types';
import type { HostRequest } from '../../../packages/plugin-contracts/src';
import type { LocalLyricsSource, LyricsParser } from '../../../packages/plugin-contracts/src/lyrics';
import type { LibraryPanelService } from '../../../packages/plugin-contracts/src/ui-layout';
import { createSettingsLoading } from './settingsLoading';
import { createRuntimeInstances } from '../runtime-management/instances';
import { createClientPackages } from '../loader/clientPackages';
import { hostClient } from '../../platform/host';
import { getReplacementChoices } from '../../plugins/content/replacementChoices';
import { loadHomepage } from './homepageControl';
import { homeLayoutAddress } from '../../plugins/ui-slots/replacementAddress';
import { reconcileStartupHomepage, waitForStartupHomepage } from './homepageStartup';

let builtinModules = applicationPlugins;
const codeListeners = new Set<() => void>();
export function subscribeApplicationCode(listener: () => void) {
  codeListeners.add(listener);
  return () => { codeListeners.delete(listener); };
}
if (import.meta.hot) {
  import.meta.hot.accept('../../plugins/application', next => {
    if (!next) return;
    builtinModules = next.applicationPlugins;
    for (const listener of [...codeListeners]) listener();
  });
}

export function createApplicationSession(bridge: LifecycleBridge & {
  bootstrapApplication(): Promise<Activation[]>;
  request(activation: Activation, request: HostRequest): Promise<unknown>;
  hmr?: HmrHost;
} & Partial<ReloadBridge>) {
  const scopedBridge = withStorageContext(bridge);
  const runtime = new BuiltinRuntime({ ...scopedBridge, extendContext(context, activation) {
    const scope = scopedBridge.extendContext?.(context, activation) ?? context;
    return activation.manifest.id === 'mono.hmr' && bridge.hmr ? bindHmrHost(scope, { ...bridge.hmr, initial: activation.hmrProfile }) : scope;
  } });
  const clients = createClientPackages(runtime.context, runtime, hostClient, () =>
    runtime.context.get('mono.plugin-manager-ui.client-catalog')?.() ?? Promise.resolve([]));
  runtime.context.provide('mono.client-packages.control', clients);
  const entries: ApplicationEntries = { activations: [], mounted: new Set() };
  const settingsLoading = createSettingsLoading();
  runtime.context.provide('mono.settings-loading', settingsLoading);
  runtime.context.provide('mono.runtime-instances', createRuntimeInstances());
  let reconciling: Promise<{ handled: boolean; snapshot?: unknown }> | undefined;
  const observers=new Set<()=>void>();
  let disposed = false;
  let stopping: Promise<void> | undefined;
  const cleanup = async () => {
    const failures: unknown[] = [];
    try { await clients.dispose(); } catch (error) { failures.push(error); }
    for (const activation of [...entries.activations].reverse()) {
      try { await retireEntry(runtime, bridge, entries, activation); }
      catch (error) { failures.push(error); }
    }
    if (failures.length) throw new AggregateError(failures, 'Application plugin cleanup failed');
    await runtime.close();
  };
  const mount = async (activation: Activation) => {
      const plugin = activation.manifest.id==='mono.sources'
        ? createRemoteSourcesPlugin()
        : activation.manifest.id === 'mono.playback'
        ? createRemotePlaybackPlugin()
        : activation.manifest.id === 'mono.library'
        ? createRemoteLibraryPlugin({})
        : activation.manifest.id === 'mono.local-lyrics-ui'
        ? createRemoteLocalLyricsPlugin()
        : activation.manifest.id === 'mono.lyrics-parser'
          ? createRemoteLyricsParserPlugin()
          : builtinModules[activation.manifest.id];
      if (!plugin) throw new Error('Unknown builtin application module');
      entries.mounted.add(activation.manifest.id);
      try { await runtime.mount(activation, settingsLoading.wrap(activation.manifest.id, plugin)); }
      catch (error) {
        if (!(error instanceof BuiltinActivationError) || !activation.optional) throw error;
        console.warn('Optional builtin page failed to activate', activation.manifest.id);
      }
  };
  let stopMainViewRequests: (() => void) | undefined;
  const ready = (async (): Promise<SlotRegistry | undefined> => {
    entries.activations = await bridge.bootstrapApplication();
    await runtime.prepareIncludes(entries.activations.flatMap(activation => activation.includePaths ?? []));
    for (const activation of entries.activations) {
      if (disposed) return undefined;
      await mount(activation);
    }
    const slots = runtime.context.get('mono.slots') as SlotRegistry | undefined;
    if (!runtime.context.get('mono.slots.renderer') || !runtime.context.get('mono.slots') || !runtime.context.get('mono.layout') || !runtime.context.get('mono.layout.panel') || !runtime.context.get('mono.navigation')) {
      throw new Error('Application UI infrastructure did not become ready');
    }
    if (!slots?.resolveRoot().length) throw new Error('Application UI Host did not become ready');
    if (!runtime.context.get('mono.library')) throw new Error('Core library service did not become ready');
    if (!runtime.context.get('mono.downloads')) throw new Error('Core downloads service did not become ready');
    if (!runtime.context.get('mono.playback')) throw new Error('Core playback service did not become ready');
    if (!disposed) {
      stopMainViewRequests = listenForMainViewRequests(runtime.context);
    }
    return disposed ? undefined : slots;
  })();
  const homepageReady = ready.then(async () => {
    if (disposed) return;
    try {
      await loadHomepage();
      if (disposed) return;
      const choice = getReplacementChoices().get(homeLayoutAddress);
      await waitForStartupHomepage(choice, async (selected, signal) => {
        const snapshot = await clients.prepareHomepage(selected, signal);
        if (!disposed && !signal.aborted && snapshot) reconcileStartupHomepage(runtime.context, snapshot);
      });
    } catch (error) {
      console.warn('Could not prepare the selected homepage', error);
    } finally {
      if (!disposed) void clients.refresh().catch(error => console.warn('Could not load Client packages', error));
    }
  });
  void homepageReady.catch(() => { /* ready owns the application activation error. */ });
  return {
    ready, homepageReady,
    reloadConfiguration() {
      if (reconciling) return reconciling;
      const task = (async () => {
        await ready;
        if (disposed) return { handled: true };
        return clients.aroundBuiltinReload(() => reloadApplicationTree({ state: entries, runtime, bridge, mount, disposed: () => disposed }));
      })();
      reconciling = task;
      void task.then(() => { reconciling = undefined; }, () => { reconciling = undefined; });
      return task;
    },
    observeServices(listener:(services:ApplicationServices)=>void){
      if(disposed){listener({});return ()=>{};}
      const stop=observeApplicationServices(runtime.context,snapshot=>{if(!disposed)listener(snapshot);});
      if(disposed){stop();return ()=>{};}
      const release=()=>{stop();observers.delete(release);};observers.add(release);return release;
    },
    get applicationContext():RemoteContext|undefined{return runtime.context.get('mono.application.context');},
    get localLyricsSource(): LocalLyricsSource | undefined { return runtime.context.get('mono.local-lyrics-ui'); },
    get lyricsParser(): LyricsParser | undefined { return runtime.context.get('mono.lyrics.parser'); },
    get sources():SourcesService|undefined {return runtime.context.get('mono.sources');},
    get downloads():DownloadService | undefined {return runtime.context.get('mono.downloads');},
    get library():LibraryService | undefined { return runtime.context.get('mono.library'); },
    get playback():PlaybackService | undefined { return runtime.context.get('mono.playback'); },
    get libraryPanel():LibraryPanelService | undefined { return runtime.context.get('mono.layout.panel'); },
    dispose() {
      if (stopping) return stopping;
      disposed = true;
      stopMainViewRequests?.();
      for(const release of [...observers])release();
      // Interrupt an in-flight replacement apply without waiting for it to report ready.
      const interrupted = (async () => {
        for (const id of [...(entries.replacements ?? [])].reverse()) {
          try { await runtime.unmount(id); } catch { break; }
        }
      })();
      stopping = (async () => {
        try { await ready; } catch { /* Cleanup still revokes authorized modules. */ }
        try { await reconciling; } catch { /* Retire the remaining graph below. */ }
        await interrupted;
        await cleanup();
      })();
      return stopping;
    },
  };
}
