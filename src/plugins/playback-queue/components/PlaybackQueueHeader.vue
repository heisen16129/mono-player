<script setup lang="ts">
import { LocateFixed } from '@lucide/vue';
import { songCount, t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import type { PlaybackQueueEntry } from '../../../../packages/plugin-contracts/src/playback';

const props = defineProps<{
  activeTrack: Track | null;
  locale: Locale;
  queueTracks: readonly PlaybackQueueEntry[];
}>();

const emit = defineEmits<{
  locate: [];
}>();
</script>

<template>
  <header class="queue-popover-head">
    <div class="queue-title-actions">
      <strong>{{ t(locale, 'playbackQueue') }}</strong>
      <button
        class="queue-locate-button"
        type="button"
        :disabled="!activeTrack || !props.queueTracks.some((entry) => (typeof entry === 'number' ? entry : entry.id) === activeTrack?.id)"
        :aria-label="t(locale, 'locateCurrentTrack')"
        :title="t(locale, 'locateCurrentTrack')"
        @click="emit('locate')"
      >
        <LocateFixed :size="15" />
      </button>
    </div>
    <span>{{ songCount(locale, queueTracks.length) }}</span>
  </header>
</template>

<style scoped>
.queue-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 50px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--smw-border-soft);
}

.queue-popover-head strong {
  color: var(--smw-text-primary);
  font: var(--smw-font-section-title);
}

.queue-title-actions {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}

.queue-locate-button {
  display: inline-grid;
  width: 24px;
  height: 24px;
  place-items: center;
  border: 0;
  color: var(--smw-icon-muted);
  background: transparent;
  cursor: pointer;
}

.queue-locate-button:hover {
  color: var(--smw-text-primary);
}

.queue-locate-button:disabled {
  cursor: default;
  color: var(--smw-icon-muted);
  opacity: 0.42;
}

.queue-popover-head span {
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
