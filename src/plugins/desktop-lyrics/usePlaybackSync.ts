import { computed, onScopeDispose, watch, type Ref } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { Track } from '../../types/music';
import { desktopLyricsReady, desktopLyricsReadyRevision } from '../playback/desktopActions';
import { queueSourceKey } from '../playback/utils/queueSource';
import { isRemoteTrack } from '../playback/utils/playback';
import { normalizeTrackLyrics, selectTrackLyricsVariant } from '../lyrics-parser/utils/trackLyrics';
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
  watch([service, desktopLyricsReady, desktopLyricsReadyRevision, source,
    () => playbackLyricVariant.value?.content ?? null, () => playbackLyricVariant.value?.format ?? null],
  ([playback, ready, revision, source, content, format], [oldPlayback, wasReady, oldRevision, oldSource]) => {
    const publication = ++publishRevision;
    const track = activeTrack.value;
    if (!playback || !ready || !track || !source) return;
    const opening = !wasReady || revision !== oldRevision || playback !== oldPlayback;
    const defaultVariant = selectTrackLyricsVariant(track.lyrics);
    const overridesTrack = isRemoteTrack(track) || Boolean(track.associatedLyrics)
      || format !== (defaultVariant?.format ?? null);
    if (!opening && source !== oldSource && !overridesTrack) return;
    if (source !== oldSource && content === null) return;
    pending = pending.then(async () => {
      if (publication !== publishRevision || !desktopLyricsReady.value || source !== (activeTrack.value && queueSourceKey(activeTrack.value))) return;
      await playback.publishLyrics({ source, content, format });
    }).catch(error => console.warn('Desktop lyrics update failed', error));
  }, { immediate: true });
}
