<script setup lang="ts">
import { readSetting, saveSettings } from '../../plugin-host/ui/featureSettings';
import { settingsText } from '../ui-language/settingsText';
import { computed } from 'vue';
import PlaybackTransitionsSettings from './components/PlaybackTransitionsSettings.vue';
import PlaybackFallbackSettings from './components/PlaybackFallbackSettings.vue';

const locale = computed(() => readSetting('locale'));
function update(patch: Record<string, unknown>) {
  saveSettings('mono.playback', patch);
}
</script>

<template>
  <details class="playback-behavior" open>
    <summary>{{ settingsText('playback.behavior') }}</summary>
    <div class="playback-behavior-body">
      <PlaybackTransitionsSettings
        :crossfade-playback="readSetting('crossfadePlayback')"
        :fade-playback="readSetting('fadePlayback')"
        :locale="locale"
        :seamless-playback="readSetting('seamlessPlayback')"
        @set-crossfade-playback="update({crossfadePlayback:$event})"
        @set-fade-playback="update({fadePlayback:$event})"
        @set-seamless-playback="update({seamlessPlayback:$event})"
      />

      <PlaybackFallbackSettings
        :locale="locale"
        :online-playback-failure-action="readSetting('onlinePlaybackFailureAction')"
        :quality-fallback="readSetting('qualityFallback')"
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
