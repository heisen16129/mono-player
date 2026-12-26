import { computed, ref, type Ref } from 'vue';
import {
  DEFAULT_LYRICS_RENDERER_ID,
  getLyricsRenderer,
  listLyricsRenderers,
  lyricsRendererRegistryVersion,
} from '../../lyrics-renderers/registry';

export function useLyricsRendererRuntime(selectedPluginId?: Ref<string>) {
  const activePluginId = selectedPluginId ?? ref(DEFAULT_LYRICS_RENDERER_ID);
  const rendererPlugins = computed(() => {
    lyricsRendererRegistryVersion.value;
    return listLyricsRenderers();
  });
  const activePlugin = computed(() => {
    lyricsRendererRegistryVersion.value;
    return getLyricsRenderer(activePluginId.value)
      ?? getLyricsRenderer(DEFAULT_LYRICS_RENDERER_ID)
      ?? rendererPlugins.value[0]
      ?? null;
  });
  const rendererError = ref<unknown | null>(null);

  function selectRenderer(pluginId: string) {
    if (!getLyricsRenderer(pluginId)) return false;
    rendererError.value = null;
    activePluginId.value = pluginId;
    return true;
  }

  function handleRendererError(error: unknown, pluginId: string) {
    rendererError.value = error;
    console.error(`[LyricsRenderer:${pluginId}] render failed`, error);
    if (pluginId !== DEFAULT_LYRICS_RENDERER_ID && getLyricsRenderer(DEFAULT_LYRICS_RENDERER_ID)) {
      activePluginId.value = DEFAULT_LYRICS_RENDERER_ID;
    }
  }

  return {
    activePlugin,
    activePluginId,
    handleRendererError,
    rendererError,
    rendererPlugins,
    selectRenderer,
  };
}
