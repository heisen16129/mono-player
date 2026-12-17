import { computed, shallowRef } from 'vue';
import type { PlaybackAdvanced, PlaybackCoverChanged, PlaybackLyricsUpdate } from '../../../../packages/plugin-contracts/src/playback-events';
import { isTrackOriginalResource } from '../../../platform/resources';
import { normalizeTrackLyrics, selectTrackLyricsVariant } from '../../lyrics-parser/utils/trackLyrics';
import { normalizedQueueSourceKey } from '../../playback/utils/queueSource';
import { normalizePath } from '../../../utils/path';

export function createDesktopPlaybackContent() {
  const current = shallowRef<PlaybackAdvanced | null>(null);
  const update = shallowRef<PlaybackLyricsUpdate | null>(null);
  let pending: PlaybackLyricsUpdate | null = null;
  let revision = 0;
  const track = computed(() => current.value?.track ?? null);
  const matches = (source: string) => {
    const value = current.value;
    const key = normalizePath(source);
    return Boolean(value?.track && (normalizedQueueSourceKey(value.track) === key || normalizePath(value.source) === key));
  };
  const variant = computed(() => selectTrackLyricsVariant(normalizeTrackLyrics(track.value)));
  return {
    track,
    lyricContent: computed(() => update.value ? update.value.content : variant.value?.content ?? null),
    lyricFormat: computed(() => update.value ? update.value.format : variant.value?.format ?? null),
    getRevision: () => revision,
    receiveCurrent(value: PlaybackAdvanced | null) {
      revision++;
      current.value = value;
      if (pending && matches(pending.source)) update.value = pending;
      else if (update.value && !matches(update.value.source)) update.value = null;
      pending = null;
    },
    receiveLyrics(value: PlaybackLyricsUpdate) {
      if (matches(value.source)) update.value = value;
      else pending = value;
    },
    receiveCover(value: PlaybackCoverChanged) {
      const event = current.value;
      const track = event?.track;
      if (!event || !track || !matches(value.path)) return;
      current.value = { ...event, track: { ...track,
        artwork: isTrackOriginalResource(track.artwork) ? track.artwork : value.artwork,
        associatedArtwork: value.associatedArtwork, coverVersion: value.coverVersion,
      } };
    },
  };
}
export type DesktopPlaybackContent = ReturnType<typeof createDesktopPlaybackContent>;
