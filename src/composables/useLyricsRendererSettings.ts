import { computed, ref, watch } from 'vue';
import type {} from '../../packages/plugin-contracts/src/settings-remote';
import type { RemoteContext } from '../plugins/remote-client/service';
import { usePluginContext } from '../plugins/remote-client/vue';
import type { PluginConfig } from '../types/plugin';
import {
  DEFAULT_LYRICS_RENDERER_ID,
  getLyricsRenderer,
  listLyricsRenderers,
  lyricsRendererRegistryVersion,
} from '../lyrics-renderers/registry';

export const activeLyricsStyleId = computed(() => {
  lyricsRendererRegistryVersion.value;
  return getLyricsRenderer(activeRendererId.value)?.id ?? DEFAULT_LYRICS_RENDERER_ID;
});
const activeRendererId = ref(DEFAULT_LYRICS_RENDERER_ID);
const rendererConfigs = ref<Record<string, PluginConfig>>({});
export const activeLyricsRendererConfig = computed(() => rendererConfigs.value[activeLyricsStyleId.value]);
const isHydrated = ref(false);
let hydrateRequest: Promise<void> | null = null;
let rendererSelectionVersion = 0;

function normalizeConfig(config: PluginConfig | undefined) {
  return config && typeof config === 'object' ? { ...config } : {};
}

export function useLyricsRendererSettings(context?: () => RemoteContext) {
  const injected = context ? undefined : usePluginContext();
  const remote = () => (context ? context() : injected!).remote['mono.settings'];
  async function loadRendererConfig(pluginId: string) {
    const plugin = getLyricsRenderer(pluginId);
    const config = plugin?.packageConfig ? await plugin.packageConfig.read()
      : await remote().read<PluginConfig>({ namespace: 'mono.lyrics-renderer.config.' + pluginId });
    if (getLyricsRenderer(pluginId) !== plugin) return;
    rendererConfigs.value = { ...rendererConfigs.value, [pluginId]: normalizeConfig(config ?? undefined) };
  }

  const rendererPlugins = computed(() => {
    lyricsRendererRegistryVersion.value;
    return listLyricsRenderers();
  });
  const activeRenderer = computed(() => {
    lyricsRendererRegistryVersion.value;
    return getLyricsRenderer(activeRendererId.value)
      ?? getLyricsRenderer(DEFAULT_LYRICS_RENDERER_ID)
      ?? rendererPlugins.value[0]
      ?? null;
  });
  const activeRendererConfig = computed(() => {
    const plugin = activeRenderer.value;
    if (!plugin) return {};
    return {
      ...(plugin.defaultConfig ?? {}),
      ...(rendererConfigs.value[plugin.id] ?? {}),
    };
  });

  function hydrateLyricsRendererSettings() {
    if (isHydrated.value) return Promise.resolve();
    if (hydrateRequest) return hydrateRequest;
    hydrateRequest = (async () => {
      const selectionVersionAtStart = rendererSelectionVersion;
      const hostConfig = await remote().read<PluginConfig>({ namespace:'mono.lyrics-renderer' }) ?? {};
      const storedRendererId = hostConfig.rendererId;
      if (
        rendererSelectionVersion === selectionVersionAtStart
        && typeof storedRendererId === 'string'
        && storedRendererId.length > 0 && storedRendererId.length <= 128
      ) {
        activeRendererId.value = storedRendererId;
      }

      await loadRendererConfig(activeRendererId.value);
      isHydrated.value = true;
    })().finally(() => {
      hydrateRequest = null;
    });
    return hydrateRequest;
  }

  function selectLyricsRenderer(pluginId: string) {
    if (!getLyricsRenderer(pluginId)) return false;
    rendererSelectionVersion += 1;
    activeRendererId.value = pluginId;
    void remote().update({ namespace:'mono.lyrics-renderer', patch:{rendererId:pluginId} }).catch(console.warn);
    void loadRendererConfig(pluginId).catch(console.warn);
    return true;
  }

  async function saveLyricsRendererConfig(pluginId: string, config: PluginConfig) {
    const plugin = getLyricsRenderer(pluginId);
    if (!plugin) return false;
    const normalizedConfig = plugin.packageConfig ? await plugin.packageConfig.write(config) : await remote().update({ namespace:'mono.lyrics-renderer.config.'+pluginId,patch:config }).then(() => normalizeConfig(config));
    rendererConfigs.value = { ...rendererConfigs.value, [pluginId]: normalizedConfig };
    return true;
  }

  watch(activeRenderer, (next, previous) => {
    const id = activeRendererId.value;
    if (previous?.id === id && next?.id !== id && next) {
      selectLyricsRenderer(next.id);
    } else if (next?.id === id && next.packageConfig && next !== previous) {
      void loadRendererConfig(id).catch(console.warn);
    }
  });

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
