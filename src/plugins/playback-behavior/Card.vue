<script setup lang="ts">
import { settingsText } from '../ui-language/settingsText';
import { computed, onMounted, onScopeDispose } from 'vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import { usePlayerStore } from '../../stores/player';
import PlaybackTransitionsSettings from './components/PlaybackTransitionsSettings.vue';
import PlaybackFallbackSettings from './components/PlaybackFallbackSettings.vue';

const props = defineProps<{ remote: RemoteNamespace<'read' | 'update', 'changed'> }>();
const player = usePlayerStore();
const locale = computed(() => player.settings.locale);
const {notify}=useNotifications();
let active=true;
let stop:(()=>Promise<void>)|undefined;
const remote=props.remote;
const apply=(value:unknown)=>{if(active)Object.assign(player.settings,value);};
let pending:Promise<unknown>=Promise.resolve();
function update(patch:Record<string,unknown>){pending=pending.then(async()=>{if(!active)return;const client=remote;apply(await client.update(patch));}).catch(error=>{if(active)notify(`播放行为保存失败：${error instanceof Error?error.message:String(error)}`,'error');});}
onMounted(async()=>{try{const client=remote;if(!active)return;let revision=0;const subscription=await client.$subscribe('changed',value=>{revision++;apply(value);});stop=()=>subscription.close();if(!active){await stop();return;}const version=revision,value=await client.read({});if(version===revision)apply(value);void subscription.done.catch(error=>{if(active)console.warn('Playback behavior subscription failed',error);});}catch(error){if(active)notify(`播放行为读取失败：${error instanceof Error?error.message:String(error)}`,'error');}});
onScopeDispose(()=>{active=false;void stop?.().catch(error=>console.warn('Playback behavior unsubscribe failed',error));});
</script>

<template>
  <details class="playback-behavior" open>
    <summary>{{ settingsText('playback.behavior') }}</summary>
    <div class="playback-behavior-body">
      <PlaybackTransitionsSettings
        :crossfade-playback="player.settings.crossfadePlayback"
        :fade-playback="player.settings.fadePlayback"
        :locale="locale"
        :seamless-playback="player.settings.seamlessPlayback"
        @set-crossfade-playback="update({crossfadePlayback:$event})"
        @set-fade-playback="update({fadePlayback:$event})"
        @set-seamless-playback="update({seamlessPlayback:$event})"
      />

      <PlaybackFallbackSettings
        :locale="locale"
        :online-playback-failure-action="player.settings.onlinePlaybackFailureAction"
        :quality-fallback="player.settings.qualityFallback"
        @set-online-playback-failure-action="update({onlinePlaybackFailureAction:$event})"
        @set-quality-fallback="update({qualityFallback:$event})"
      />
    </div>
  </details>
</template>

<style scoped>
.playback-behavior {
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--smw-border);
  border-radius: 12px;
  background: var(--smw-bg-panel);
}

summary {
  position: relative;
  padding-right: 20px;
  list-style: none;
  color: var(--smw-text-primary);
  font-size: 13px;
  font-weight: 650;
  cursor: pointer;
}

summary::-webkit-details-marker { display: none; }
summary::after { content: '▸'; position: absolute; right: 0; top: 0; }
.playback-behavior[open] > summary::after { content: '▾'; }

.playback-behavior-body {
  display: grid;
  gap: 16px;
  margin-top: 14px;
}

.playback-behavior-body :deep(.setting-group > p) {
  font-size: 12px;
  font-weight: 650;
}
</style>
