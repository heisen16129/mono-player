<script setup lang="ts">
import { readSetting } from '../../../plugin-host/ui/featureSettings';
import { settingsText } from '../../ui-language/settingsText';
import { computed } from 'vue';
import type { PanelSnapshot } from '../../ui-settings/panelSnapshot';
import type { PlaybackBehavior, PlaybackBehaviorRemote } from './types';
import PlaybackTransitionsSettings from './components/PlaybackTransitionsSettings.vue';
import PlaybackFallbackSettings from './components/PlaybackFallbackSettings.vue';

const locale = computed(() => readSetting('locale'));
const props = defineProps<{ remote: PlaybackBehaviorRemote; reportError(error: unknown): void; snapshot: PanelSnapshot<PlaybackBehavior> }>();
const { value: behavior, error } = props.snapshot;
function update(patch: Partial<PlaybackBehavior>) {
  void props.snapshot.write(() => props.remote.updateBehavior<PlaybackBehavior>(patch)).catch(props.reportError);
}
</script>

<template>
  <details class="playback-behavior" open>
    <summary>{{ settingsText('playback.behavior') }}</summary>
    <div v-if="behavior" class="playback-behavior-body">
      <PlaybackTransitionsSettings
        :crossfade-playback="behavior.crossfadePlayback"
        :fade-playback="behavior.fadePlayback"
        :locale="locale"
        :seamless-playback="behavior.seamlessPlayback"
        @set-crossfade-playback="update({crossfadePlayback:$event})"
        @set-fade-playback="update({fadePlayback:$event})"
        @set-seamless-playback="update({seamlessPlayback:$event})"
      />

      <PlaybackFallbackSettings
        :locale="locale"
        :online-playback-failure-action="behavior.onlinePlaybackFailureAction"
        :quality-fallback="behavior.qualityFallback"
        @set-online-playback-failure-action="update({onlinePlaybackFailureAction:$event})"
        @set-quality-fallback="update({qualityFallback:$event})"
      />
    </div>
    <p v-else-if="error" role="alert">{{ error }}</p>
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
  font: var(--smw-font-section-title);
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
  font: var(--smw-font-section-title);
}
</style>
