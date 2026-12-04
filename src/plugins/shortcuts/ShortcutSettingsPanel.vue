<script setup lang="ts">
import { readSetting, saveSetting, saveSettings } from '../../plugin-host/ui/featureSettings';
import { settingsText } from '../../plugins/ui-language/settingsText';
import { computed } from 'vue';
import { DEFAULT_SHORTCUT_BINDINGS } from './store/defaults';
import type { ShortcutAction, ShortcutBindings } from './types/shortcuts';
import { normalizeShortcutValue, SHORTCUT_ACTIONS } from './utils/shortcuts';
import ShortcutRecorderField from './components/ShortcutRecorderField.vue';



interface ShortcutRow {
  action: ShortcutAction;
  label: string;
}

const text = computed(() => shortcutText());
const rows = computed<ShortcutRow[]>(() => SHORTCUT_ACTIONS.map((action) => ({
  action,
  label: text.value.actions[action],
})));
const appConflicts = computed(() => findConflicts(readSetting('appShortcuts')));

function setEnableAppShortcuts(event: Event) {
  saveSetting('enableAppShortcuts', (event.target as HTMLInputElement).checked);
}

function setAppShortcut(action: ShortcutAction, shortcut: string) {
  saveSettings('mono.shortcuts', { appShortcuts: { [action]: shortcut } });
}

function resetAppShortcut(action: ShortcutAction) {
  setAppShortcut(action, DEFAULT_SHORTCUT_BINDINGS[action]);
}

function findConflicts(bindings: ShortcutBindings) {
  const used = new Map<string, ShortcutAction[]>();
  for (const action of SHORTCUT_ACTIONS) {
    const shortcut = normalizeShortcutValue(bindings[action]);
    if (!shortcut) continue;
    used.set(shortcut, [...(used.get(shortcut) ?? []), action]);
  }

  return new Set(
    [...used.values()]
      .filter((actions) => actions.length > 1)
      .flat(),
  );
}

function shortcutText() {
  return {
    appColumn: settingsText('in.app.shortcut'),
    conflict: settingsText('duplicate.shortcuts.will.use.the.first.matched.action'),
    reset: settingsText('reset.shortcut'),
    section: settingsText('shortcuts'),
    enableApp: settingsText('enable.in.app.shortcuts'),
    empty: settingsText('empty'),
    record: settingsText('click.and.press.keys'),
    actions: {
      nextTrack: settingsText('play.next'),
      previousTrack: settingsText('play.previous'),
      toggleDesktopLyrics: settingsText('open.close.desktop.lyrics'),
      toggleFavorite: settingsText('like.current.song'),
      togglePlayback: settingsText('play.pause'),
      togglePlaybackMode: settingsText('switch.playback.mode'),
      volumeDown: settingsText('volume.down'),
      volumeUp: settingsText('volume.up'),
    } satisfies Record<ShortcutAction, string>,
  };
}
</script>

<template>
  <section class="settings-section">
    <h2>{{ text.section }}</h2>

    <div class="setting-group">
      <label class="option-row">
        <input type="checkbox" :checked="readSetting('enableAppShortcuts')" @change="setEnableAppShortcuts" />
        {{ text.enableApp }}
      </label>
    </div>

    <div class="setting-group">
      <p>{{ text.appColumn }}</p>

      <div class="shortcut-list">
        <div v-for="row in rows" :key="row.action" class="shortcut-row">
          <span class="shortcut-action">{{ row.label }}</span>
          <ShortcutRecorderField
            :empty-label="text.empty"
            :has-conflict="appConflicts.has(row.action)"
            :label="text.record"
            :reset-label="text.reset"
            :value="readSetting('appShortcuts')[row.action]"
            @change="setAppShortcut(row.action, $event)"
            @reset="resetAppShortcut(row.action)"
          />
        </div>
      </div>
    </div>

    <small v-if="appConflicts.size" class="shortcut-note is-warning">{{ text.conflict }}</small>
  </section>
</template>

<style scoped>
.settings-section {
  display: grid;
  gap: 12px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--smw-border);
}

.settings-section h2 {
  margin: 0;
  font: var(--smw-font-section-title);
}

.setting-group {
  display: grid;
  gap: 8px;
}

.setting-group p {
  margin: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-section-title);
}

.option-row {
  display: inline-flex;
  gap: 9px;
  align-items: center;
  min-height: 20px;
  color: var(--smw-text-body);
  font: var(--smw-font-control);
}

.option-row input[type="checkbox"] {
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--smw-button-primary);
}

.shortcut-list {
  display: grid;
  gap: 10px;
  max-width: 560px;
}

.shortcut-row {
  display: grid;
  grid-template-columns: 178px minmax(0, 1fr);
  gap: 16px;
  align-items: center;
}

.shortcut-action {
  min-width: 0;
  color: var(--smw-text-body);
  font: var(--smw-font-body);
}

.shortcut-note {
  color: var(--smw-text-muted);
  font: var(--smw-font-caption);
}

.shortcut-note.is-warning {
  color: #b75050;
}

@media (max-width: 820px) {
  .shortcut-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
}
</style>

