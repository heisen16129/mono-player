import { computed, onScopeDispose, watch, type Ref } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { Track } from '../../types/music';
import { queueSourceKey } from '../playback/utils/queueSource';
import { normalizeTrackLyrics } from '../lyrics-parser/utils/trackLyrics';
import { lyricTrackKey } from '../lyrics-search/formatSelection';
import { usePlaybackLyricFormat } from '../lyrics-search/useFormat';

export function useDesktopLyricsSync(service: () => CorePlayback | undefined, activeTrack: Readonly<Ref<Track | null>>) {
  const metadata = computed(() => normalizeTrackLyrics(activeTrack.value));
  const { playbackLyricVariant } = usePlaybackLyricFormat({
    activeTrack, playbackLyricMetadata: metadata, lyricsTrackKey: lyricTrackKey,
  });
  const source = computed(() => activeTrack.value ? queueSourceKey(activeTrack.value) : '');
  let publishRevision = 0;
  let pending = Promise.resolve();
  onScopeDispose(() => { publishRevision++; });
  watch([service, source,
    () => playbackLyricVariant.value?.content ?? null, () => playbackLyricVariant.value?.format ?? null],
  ([playback, source, content, format], previous) => {
    const publication = ++publishRevision;
    if (!playback || !source || (source !== previous?.[1] && content === null)) return;
    pending = pending.then(async () => {
      if (publication !== publishRevision || source !== (activeTrack.value && queueSourceKey(activeTrack.value))) return;
      await playback.publishLyrics({ source, content, format });
    }).catch(error => console.warn('Desktop lyrics update failed', error));
  }, { immediate: true });
}
