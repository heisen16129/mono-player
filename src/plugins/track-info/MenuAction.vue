<script setup lang="ts">
import { computed, toRef } from 'vue';
import { usePlayerStore } from '../../stores/player';
import { useLocalTrackMenu } from '../track-context-menu/useLocalTrack';
import { Clock3 } from '@lucide/vue';
import type { Track } from '../../types/music';
import type { TrackInfoService } from './types';
import { usePluginContext } from '../remote-client/vue';
import type {} from '../track-context-menu';
import { useNotifications } from '../notifications/composables/useNotifications';
import { getErrorMessage } from '../../utils/error';
import { uiText } from '../ui-language/uiText';
const props = defineProps<{ track: Track; info: TrackInfoService }>();
const player = usePlayerStore();
const localTrackMenu = useLocalTrackMenu(toRef(props, 'track'));
const canRefreshDuration = computed(() => localTrackMenu.value && player.settings.enableTrackDurationRefresh);
const ctx = usePluginContext();
const { notify } = useNotifications();
async function refresh() {
  if (!canRefreshDuration.value) return;
  const menu = ctx.get('mono.track-context-menu');
  const snapshot = menu?.getSnapshot();
  try {
    await props.info.refreshDuration({ id: props.track.id, path: props.track.path });
    notify('歌曲时长已更新', 'success');
  } catch (error) { notify(`读取歌曲时长失败：${getErrorMessage(error)}`); }
  finally { if (menu?.getSnapshot() === snapshot) menu?.close(); }
}
</script>
<template>
  <button v-if="canRefreshDuration" type="button" role="menuitem" :disabled="!track.path" @click="refresh">
    <Clock3 :size="16" />{{ uiText('重新读取歌曲时长') }}
  </button>
</template>
