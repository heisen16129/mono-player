<script setup lang="ts">
import { usePluginContext } from '../remote-client/vue';
import type {} from './index';
import { computed, onScopeDispose } from 'vue';
import { SlotOutlet, useSlotOutlet } from '../ui-slots/renderer';
import { usePlaybackClock } from '../playback/useClock';
import { usePlayerStore } from '../../stores/player';
import { useDockBackground } from '../track-cover/useDockBackground';
import { formatDuration } from '../../utils/format';
import type { PlayerDockProps, PlayerDockEmits } from './types/playerDock';
import NowPlayingInfo from './components/NowPlayingInfo.vue';
const props=defineProps<PlayerDockProps>(),emit=defineEmits<PlayerDockEmits>();
onScopeDispose(usePluginContext()['mono.playback-bar.controls'].attach(useSlotOutlet()));
const player=usePlayerStore(),{playbackTime}=usePlaybackClock();
const {coverUrl,dockStyle,hasThemeBackground}=useDockBackground({activeTrack:computed(()=>props.activeTrack)});
const nowPlayingInfoProps=computed(()=>({activeTrack:props.activeTrack,locale:player.settings.locale,lyricsOpen:props.lyricsOpen,
  currentTime:playbackTime.value,totalDurationLabel:formatDuration(props.activeTrack?.duration??0),
}));
</script>

<template>
  <footer
    class="player-dock"
    :class="{ 'has-cover-background': coverUrl && !hasThemeBackground }"
    :style="dockStyle"
    @mouseenter="emit('mouseenter')"
    @mouseleave="emit('mouseleave')"
  >
    <NowPlayingInfo
      v-bind="nowPlayingInfoProps"
    />

    <SlotOutlet name="player.controls" :slot-props="{ scene: 'dock' }" />
  </footer>
</template>

<style scoped>
.player-dock {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  grid-row: 2;
  display: grid;
  grid-template-columns: minmax(240px, 1fr) minmax(240px, 390px) minmax(340px, 1.35fr);
  gap: 14px;
  align-items: center;
  min-height: var(--player-height);
  padding: 10px var(--player-dock-padding-x);
  border-top: 1px solid var(--smw-window-border);
  background: var(--smw-player-bg);
  transition:
    transform 260ms cubic-bezier(0.22, 0.76, 0.22, 1),
    opacity 180ms ease,
    border-color 180ms ease,
    background-color 180ms ease;
  will-change: transform, opacity;
}

</style>
