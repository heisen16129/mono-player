import { computed, onScopeDispose, ref, watch } from 'vue';
import type {} from '../../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../remote-client/service';
import { usePluginContext } from '../remote-client/vue';
import type { PluginConfig } from '../../types/plugin';
import {
  DEFAULT_LYRICS_RENDERER_ID,
  getLyricsRenderer,
  listLyricsRenderers,
  lyricsRendererRegistryVersion,
} from './registry';

export const activeLyricsStyleId = computed(() => {
  lyricsRendererRegistryVersion.value;
  return getLyricsRenderer(activeRendererId.value)?.id ?? DEFAULT_LYRICS_RENDERER_ID;
});
const activeRendererId = ref(DEFAULT_LYRICS_RENDERER_ID);
export const activeLyricsRenderer = computed(() => {
  lyricsRendererRegistryVersion.value;
  return getLyricsRenderer(activeRendererId.value)
    ?? getLyricsRenderer(DEFAULT_LYRICS_RENDERER_ID)
    ?? listLyricsRenderers()[0]
    ?? null;
});

const rendererConfigs = ref<Record<string, PluginConfig>>({});
export const activeLyricsRendererConfig = computed(() => rendererConfigs.value[activeLyricsStyleId.value]);
const isHydrated = ref(false);
let hydrateRequest: Promise<void> | null = null;
let rendererSelectionVersion = 0;

function normalizeConfig(config: PluginConfig | undefined) {
  return config && typeof config === 'object' ? { ...config } : {};
}

export function useLyricsRendererSettings(context?: () => RemoteContext) {
  let active = true;
  onScopeDispose(() => { active = false; });
  const injected = context ? undefined : usePluginContext();
  const remote = () => (context ? context() : injected!).remote['mono.settings-host-service'];
  async function loadRendererConfig(pluginId: string) {
    const plugin = getLyricsRenderer(pluginId);
    const config = plugin?.packageConfig ? await plugin.packageConfig.read()
      : await remote().read<PluginConfig>({ namespace: 'mono.lyrics-renderer.config.' + pluginId });
    if (!active || getLyricsRenderer(pluginId) !== plugin) return;
    rendererConfigs.value = { ...rendererConfigs.value, [pluginId]: normalizeConfig(config ?? undefined) };
  }

  const rendererPlugins = computed(() => {
    lyricsRendererRegistryVersion.value;
    return listLyricsRenderers();
  });
  const activeRenderer = activeLyricsRenderer;
  const activeRendererConfig = computed(() => {
    const plugin = activeRenderer.value;
    if (!plugin) return {};
    return {
      ...(plugin.defaultConfig ?? {}),
      ...(rendererConfigs.value[plugin.id] ?? {}),
    };
  });

  function hydrateLyricsRendererSettings(): Promise<void> {
    if (!active || isHydrated.value) return Promise.resolve();
    if (hydrateRequest) return hydrateRequest.then(() => { if (active && !isHydrated.value) return hydrateLyricsRendererSettings(); });
    hydrateRequest = (async () => {
      const selectionVersionAtStart = rendererSelectionVersion;
      const hostConfig = await remote().read<PluginConfig>({ namespace:'mono.lyrics-renderer' }) ?? {};
      if (!active) return;
      const storedRendererId = hostConfig.rendererId;
      if (
        rendererSelectionVersion === selectionVersionAtStart
        && typeof storedRendererId === 'string'
        && storedRendererId.length > 0 && storedRendererId.length <= 128
      ) {
        activeRendererId.value = storedRendererId;
      }

      await loadRendererConfig(activeRendererId.value);
      if (active) isHydrated.value = true;
    })().finally(() => {
      hydrateRequest = null;
    });
    return hydrateRequest;
  }

  function selectLyricsRenderer(pluginId: string) {
    if (!active || !getLyricsRenderer(pluginId)) return false;
    rendererSelectionVersion += 1;
    activeRendererId.value = pluginId;
    void remote().update({ namespace:'mono.lyrics-renderer', patch:{rendererId:pluginId} }).catch(console.warn);
    void loadRendererConfig(pluginId).catch(console.warn);
    return true;
  }

  async function saveLyricsRendererConfig(pluginId: string, config: PluginConfig) {
    const plugin = getLyricsRenderer(pluginId);
    if (!active || !plugin) return false;
    const normalizedConfig = plugin.packageConfig ? await plugin.packageConfig.write(config) : await remote().update({ namespace:'mono.lyrics-renderer.config.'+pluginId,patch:config }).then(() => normalizeConfig(config));
    if (!active) return false;
    rendererConfigs.value = { ...rendererConfigs.value, [pluginId]: normalizedConfig };
    return true;
  }

  watch(activeRenderer, (next, previous) => {
    // Registration may disappear between plugin revisions. A fallback only
    // changes what renders; it must never save a different user selection.
    if (next && next !== previous && (next.packageConfig || !rendererConfigs.value[next.id])) {
      void loadRendererConfig(next.id).catch(console.warn);
    }
  });

  watch(activeRenderer, (plugin, _, onCleanup) => {
    if (!plugin?.packageConfig?.subscribe) return;
    onCleanup(plugin.packageConfig.subscribe(config => {
      if (!active || getLyricsRenderer(plugin.id) !== plugin) return;
      rendererConfigs.value = { ...rendererConfigs.value, [plugin.id]: normalizeConfig(config) };
    }));
  }, { immediate: true });
  return {
    activeRenderer,
    activeRendererConfig,
    activeRendererId,
    hydrateLyricsRendererSettings,
    isHydrated,
    rendererPlugins,
    saveLyricsRendererConfig,
    reloadLyricsRendererConfig: loadRendererConfig,
    selectLyricsRenderer,
  };
}
