<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { useFileSelection } from '../../storage-files/vue';
const { selectFolders } = useFileSelection();
import { ExternalLink, FolderOpen, RefreshCw, X } from '@lucide/vue';
import { isTauri } from '@tauri-apps/api/core';
import { onMounted, ref } from 'vue';
import { type WallpaperEngineLibrarySnapshot, type WallpaperEngineProject } from '../types/wallpaperEngine';
import { usePluginContext } from '../../remote-client/vue';
const ctx = usePluginContext();
import WallpaperProjectPreview from './WallpaperProjectPreview.vue';

const props = defineProps<{
  locale: import('../../ui-language/types/locale').Locale;
  manualRoot: string;
  selectedId: string;
}>();

const emit = defineEmits<{
  close: [];
  select: [project: WallpaperEngineProject, manualRoot: string];
}>();

const snapshot = ref<WallpaperEngineLibrarySnapshot | null>(null);
const manualRoot = ref(props.manualRoot);
const loading = ref(false);
const error = ref('');
const previewRevision = ref(0);
const previewing = ref('');
const previewError = ref('');
const desktop = isTauri();

async function openInteractivePreview(project: WallpaperEngineProject) {
  if (!desktop || !project.webPlayable || previewing.value) return;
  previewing.value = project.id;
  previewError.value = '';
  try {
    const api = ctx.remote['mono.wallpaper-engine-host-service'];
    if (typeof api?.openWallpaperEngineWebPreview !== 'function') {
      previewError.value = settingsText('wallpaper.interactive.preview.restart');
      return;
    }
    await api.openWallpaperEngineWebPreview({projectId: project.id}, {timeoutMs:15000});
  } catch (reason) {
    previewError.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    previewing.value = '';
  }
}

function projectBadge(project: WallpaperEngineProject) {
  if (project.enginePlayable) return 'Scene';
  if (project.mediaType === 'video') return settingsText('video');
  if (project.mediaType === 'image') return settingsText('image');
  if (project.projectType === 'web') return settingsText('web.preview');
  if (project.projectType === 'application') return settingsText('app.preview');
  return settingsText('preview');
}

function canSelectProject(project: WallpaperEngineProject) {
  return project.playable || project.enginePlayable || Boolean(project.previewPath);
}

async function refresh() {
  loading.value = true;
  error.value = '';
  try {
    snapshot.value = await ctx.remote['mono.wallpaper-engine-host-service'].listWallpaperEngineProjects<WallpaperEngineLibrarySnapshot>({manualRoot:manualRoot.value||null}, {timeoutMs:30000});
    previewRevision.value++;
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    loading.value = false;
  }
}

async function chooseDirectory() {
  const selected = (await selectFolders({
    multiple: false,
    title: settingsText('choose.wallpaper.engine.project.directory'),
  }))?.[0];
  if (typeof selected !== 'string') return;
  manualRoot.value = selected;
  await refresh();
}

function selectProject(project: WallpaperEngineProject) {
  if (!canSelectProject(project)) return;
  emit('select', project, manualRoot.value);
}

onMounted(refresh);
</script>

<template>
  <Teleport to="body">
    <div class="wallpaper-picker-backdrop" @click.self="emit('close')">
      <section class="wallpaper-picker settings-typography" role="dialog" aria-modal="true" :aria-label="settingsText('wallpaper.engine.library')">
        <header>
          <span>
            <strong>{{ settingsText('wallpaper.engine.library') }}</strong>
            <small v-if="snapshot">
              {{ snapshot.count }} {{ settingsText('projects') }}
              · {{ snapshot.engineAvailable ? (settingsText('engine.ready')) : (settingsText('engine.not.found')) }}
            </small>
            <small v-else>{{ settingsText('scanning.steam.libraries') }}</small>
          </span>
          <button type="button" :title="settingsText('close')" @click="emit('close')"><X :size="18" /></button>
        </header>

        <div class="picker-toolbar">
          <button type="button" @click="chooseDirectory"><FolderOpen :size="15" />{{ settingsText('import.directory') }}</button>
          <button type="button" :disabled="loading" @click="refresh"><RefreshCw :size="15" :class="{ spinning: loading }" />{{ settingsText('rescan') }}</button>
          <span v-if="manualRoot" :title="manualRoot">{{ manualRoot }}</span>
        </div>

        <p v-if="error" class="picker-status error">{{ error }}</p>
        <p v-else-if="loading && !snapshot" class="picker-status">{{ settingsText('scanning') }}</p>
        <p v-else-if="snapshot && !snapshot.projects.length" class="picker-status">
          {{ settingsText('no.wallpaper.engine.projects.were.found') }}
        </p>

        <div v-else class="project-grid">
          <p v-if="previewError" role="alert" class="picker-status error project-error">{{ previewError }}</p>
          <article v-for="project in snapshot?.projects" :key="project.id" class="project-card">
          <button
            class="project-item"
            :class="{ selected: project.id === selectedId, disabled: !canSelectProject(project) }"
            type="button"
            :disabled="!canSelectProject(project)"
            @click="selectProject(project)"
          >
            <span class="project-preview">
              <WallpaperProjectPreview :key="`${project.id}:${previewRevision}`" :url="project.previewUrl" />
              <small>{{ projectBadge(project) }}</small>
            </span>
            <span class="project-copy">
              <strong :title="project.title">{{ project.title }}</strong>
              <small>{{ project.sourceLabel }}</small>
            </span>
          </button>
          <button
            v-if="desktop && project.webPlayable"
            type="button"
            class="project-interactive"
            :disabled="!!previewing"
            @click="openInteractivePreview(project)"
          ><ExternalLink :size="13" />{{ settingsText('wallpaper.interactive.preview') }}</button>
          </article>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.wallpaper-picker-backdrop {
  position: fixed;
  z-index: 10000;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.45);
}

.wallpaper-picker {
  display: grid;
  width: min(860px, 100%);
  max-height: min(720px, calc(100vh - 48px));
  grid-template-rows: auto auto minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--smw-border-strong);
  border-radius: 8px;
  color: var(--smw-text-body);
  background: var(--smw-bg-panel);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.28);
}

header,
.picker-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--smw-border);
}

header { justify-content: space-between; }
header > span { display: grid; gap: 2px; }
header strong { font: var(--smw-font-panel-title); }
header small,
.picker-toolbar > span,
.project-copy small { color: var(--smw-text-secondary); font: var(--smw-font-caption); }

header button,
.picker-toolbar button {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--smw-border);
  border-radius: 7px;
  color: inherit;
  background: var(--smw-bg-input);
  font: var(--smw-font-control);
  cursor: pointer;
}

header button { width: 32px; padding: 0; }
.picker-toolbar button { font: var(--smw-font-dialog-action); }
.picker-toolbar > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picker-toolbar button:disabled { opacity: .5; }
.spinning { animation: spin .8s linear infinite; }

.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 8px;
  overflow: auto;
  padding: 12px;
  scrollbar-color: var(--smw-scrollbar-thumb) transparent;
  scrollbar-width: thin;
}

.project-error { grid-column: 1 / -1; padding: 8px; }
.project-card { display: grid; align-content: start; min-width: 0; gap: 4px; }
.project-interactive {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  min-height: 26px; border: 1px solid var(--smw-border); border-radius: 6px;
  background: var(--smw-bg-input); color: var(--smw-text-body); font: var(--smw-font-caption); cursor: pointer;
}
.project-interactive:hover:not(:disabled) { background: var(--smw-bg-selected); }
.project-interactive:disabled { opacity: .55; }
.project-item {
  display: grid;
  min-width: 0;
  gap: 7px;
  padding: 7px;
  border: 1px solid var(--smw-border);
  border-radius: 8px;
  color: inherit;
  background: var(--smw-bg-canvas);
  text-align: left;
  cursor: pointer;
}

.project-item:hover:not(:disabled),
.project-item.selected { border-color: var(--smw-button-primary); background: var(--smw-bg-selected); }
.project-item.disabled { opacity: .46; cursor: default; }
.project-preview { position: relative; display: grid; aspect-ratio: 16 / 10; place-items: center; overflow: hidden; border-radius: 6px; background: var(--smw-bg-input); }
.project-preview > span { color: var(--smw-text-secondary); font-size: 18px; font-weight: 760; }
.project-preview small { position: absolute; right: 5px; bottom: 5px; padding: 2px 5px; border-radius: 4px; color: #fff; background: rgba(0, 0, 0, .68); font: var(--smw-font-caption); }
.project-copy { display: grid; min-width: 0; gap: 2px; }
.project-copy strong { overflow: hidden; font: var(--smw-font-nav); text-overflow: ellipsis; white-space: nowrap; }
.picker-status { margin: 0; padding: 34px 16px; color: var(--smw-text-secondary); text-align: center; }
.picker-status.error { color: var(--smw-danger, #d14343); }

@keyframes spin { to { transform: rotate(360deg); } }
</style>
