import { computed, onMounted, onUnmounted, shallowRef, watch } from 'vue';
import type { RemoteContext } from '../plugins/remote-client/service';
import type {} from '../plugins/sources/events';
import type {CoreSources,SourceProvider} from '../../packages/plugin-contracts/src/sources';
import type {Ref} from 'vue';


export function useMusicSourcePluginAvailability(sources:Readonly<Ref<CoreSources|undefined>>, context:Readonly<Ref<RemoteContext|undefined>>) {
  const catalog=shallowRef<{music:SourceProvider[];lyrics:SourceProvider[]}>({music:[],lyrics:[]});
  let generation=0,active=true;

  async function refreshMusicSourcePluginAvailability() {
    const revision=++generation,service=sources.value;
    if (!active || !service) {
      catalog.value={music:[],lyrics:[]};
      return;
    }

    const [music,lyrics]=await Promise.all([service.listSources({capability:'music'}).catch(()=>[]),service.listSources({capability:'lyrics'}).catch(()=>[])]);
    if(active && revision===generation && sources.value===service)catalog.value={music,lyrics};

  }

  function handlePluginsChanged() {
    void refreshMusicSourcePluginAvailability();
  }

  const stopContext = watch(context, (ctx, _previous, cleanup) => {
    if (ctx) cleanup(ctx.on('mono/sources/changed', handlePluginsChanged));
    handlePluginsChanged();
  }, { immediate: true, flush: 'sync' });
  onMounted(handlePluginsChanged);
  onUnmounted(() => {
    active=false;generation++;catalog.value={music:[],lyrics:[]};stopContext();
  });

  watch(sources,()=>{catalog.value={music:[],lyrics:[]};void refreshMusicSourcePluginAvailability();},{flush:'sync'});

  const hasMusicSourcePlugin = computed(() => catalog.value.music.some(provider=>provider.enabled));
  const hasNativeSources=computed(()=>[...catalog.value.music,...catalog.value.lyrics].some(provider=>provider.enabled));

  return {
    hasMusicSourcePlugin,
    hasNativeSources,
    refreshMusicSourcePluginAvailability,
  };
}
