<script setup lang="ts">
import { onScopeDispose, watch } from 'vue';
import PluginPackagePage from '../../../components/plugins/PluginPackagePage.vue';
import { useArtworkResources } from '../../../composables/useArtworkResource';
import { useTrackPlayback } from '../../playback/useTrackPlayback';
import type { WorkspaceTrackListProps } from '../../workspace-view/types/workspace';
import type { Track } from '../../../types/music';
import type { HostRequest } from '../../../../packages/plugin-contracts/src';
import { bindTrackPage } from '../../../plugin-host/pages/trackPage';

const props = defineProps<WorkspaceTrackListProps & { query: string; pluginId: string; expectedRevision: string }>();
const emit = defineEmits<{ 'update:query': [query: string]; failed: [error: unknown] }>();
const resources = useArtworkResources();
let revision = 0;
const watchPage = (changed: () => void) => watch(() => [props.tracks, props.activeTrack?.id, props.query], () => { revision++; changed(); });
const life = new AbortController();
onScopeDispose(() => life.abort());
const { play } = useTrackPlayback(() => props.tracks.filter(track => Boolean(track.path)));
async function cover(track: Track) {
  const source = track.associatedArtwork || track.artwork;
  if (!source || !resources) return null;
  const resource = await resources.acquire(source, track.coverVersion, track.id, false, life.signal);
  try {
    const response = await fetch(resource.url, { signal: life.signal });
    if (!response.ok) return null;
    const bitmap = await createImageBitmap(await response.blob());
    try {
      const canvas = document.createElement('canvas');
      for (const size of [224, 128, 64]) {
        const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const encoded = canvas.toDataURL('image/jpeg', .76);
        if (encoded.length < 48_000) return encoded;
      }
      return null;
    } finally { bitmap.close(); }
  } finally { resource.release(); }
}
function bindPage(dispatch: (request: HostRequest) => Promise<unknown>, isCurrent: () => boolean) {
  return bindTrackPage(dispatch, {
    tracks: () => props.tracks, query: () => props.query,
    search: value => emit('update:query', value), revision: () => revision,
    current: () => props.activeTrack, cover, play,
  }, () => !life.signal.aborted && isCurrent());
}
function fatal(error: unknown) { emit('failed', error); }
</script>
<template>
  <PluginPackagePage :plugin-id="pluginId" :expected-revision="expectedRevision" :bind-page="bindPage" :watch-track-page="watchPage" @failed="fatal" />
</template>
