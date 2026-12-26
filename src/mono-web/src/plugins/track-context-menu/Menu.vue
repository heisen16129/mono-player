<script setup lang="ts">
import { uiText } from '../ui-language/uiText';
import { t } from '../ui-language/i18n';
import type { TrackContextMenuProps } from './types/menu';
import type { Track } from '../../types/music';
import { artistLabel } from '../../utils/artist';
import { SlotOutlet } from '../ui-slots/renderer';
import type {} from '../base-context-menu';
import { usePluginContext } from '../remote-client/vue';
const BaseContextMenu = usePluginContext()['mono.base-context-menu'].component;
import TrackContextMenuMeta from './components/TrackContextMenuMeta.vue';

defineProps<TrackContextMenuProps>();


function getTrackSourceLabel(track: Track) {
  return track.sourceName
    ?? pluginIdFromPath(track.path)
    ?? (uiText('本地'));
}

function getTrackSourceId(track: Track) {
  return track.sourceId ?? String(track.id).padStart(10, '0');
}

function pluginIdFromPath(path: string) {
  const match = path.match(/^plugin:\/\/([^/]+)/);
  return match?.[1] ?? null;
}
</script>

<template>
  <BaseContextMenu :x="menu.x" :y="menu.y">
    <TrackContextMenuMeta
      :album-label="menu.track.album || t(locale, 'localMusic')"
      :artist-label="artistLabel(menu.track.artist, t(locale, 'unknownArtist'))"
      :source-id="getTrackSourceId(menu.track)"
      :source-label="getTrackSourceLabel(menu.track)"
    />
    <div class="context-menu-actions">
      <SlotOutlet name="track.menu.actions" :slot-props="{
        track: menu.track,
      }" />
    </div>
  </BaseContextMenu>
</template>
