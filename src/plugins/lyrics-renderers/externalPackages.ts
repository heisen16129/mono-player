import { usePlayerStore } from '../../stores/player';
import { withPluginContext } from '../remote-client/vue';
import { computed, defineComponent, h, markRaw, ref, type PropType } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../plugin-manager-ui/events';
import type { ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { LyricsRendererContext, LyricsRendererPlugin } from './types/lyricsRenderer';
import type { PluginConfig, PluginConfigField } from '../../types/plugin';
import { listHostPackages, type HostPackage } from '../../plugin-host/package-management/packages';
import { getHostPluginConfig, saveHostPluginConfig } from '../../plugin-host/config/access';
import { registerLyricsRenderer, getLyricsRenderer } from './registry';
import { lyricsBackgrounds, registerLyricsBackground } from './backgrounds/registry';
import { externalLyricsBackgrounds, numericBackgroundOptions } from './backgrounds/externalBackgroundMetadata';
import PluginPackagePage from '../../components/plugins/PluginPackagePage.vue';
import { matchSubtitleTracks } from './subtitleTracks';
import LyricsRendererSurface from './components/LyricsRendererSurface.vue';
import { useLyricsAppearance } from './composables/useLyricsAppearance';
import { fontFamily } from './appearance';
import { lyricsBackgroundState } from './lyricsBackgroundState';
import { packageLyricsStyles } from './packageLyricsStyles';
import { normalizeTrackLyrics, selectTrackLyricsVariant } from '../lyrics-parser/utils/trackLyrics';
import { queueSourceKey } from '../playback/utils/queueSource';
import { isRemoteTrack } from '../playback/utils/playback';
import { findPluginTrackForQueueTrack } from '../playback/utils/onlineTrack';
import { getPluginLyricsMetadata } from '../lyrics-search/services/search';
import type {} from '../local-lyrics-service';
import type { LocalLyricsSource } from '../../../packages/plugin-contracts/src/lyrics';
import type { CoreSources } from '../../../packages/plugin-contracts/src/sources';

function rendererFor(ctx: Context, item: HostPackage, style?: ReturnType<typeof packageLyricsStyles>[number]): LyricsRendererPlugin {
  const PackagePage = withPluginContext(PluginPackagePage, ctx);
  const { id, name, configSchema } = item.manifest;
  const presentation = item.manifest.modules[0]?.lyricsPresentation;
  const edgeToEdge = style?.edgeToEdge ?? presentation?.edgeToEdge ?? false;
  const options = Object.entries(configSchema?.fields ?? {}).filter(([, field]) => field.type !== 'string' || !field.secret);
  const fields: PluginConfigField[] = options.map(([key, field]) => ({
    key, label: field.title, defaultValue: field.default,
    type: field.type === 'boolean' ? 'switch' : field.type === 'number' ? 'number' : field.options ? 'select' : 'text',
    ...(field.type === 'number' ? { min: field.minimum, max: field.maximum,
      step: [field.minimum, field.maximum, field.default].some(value => value !== undefined && !Number.isInteger(value)) ? .01 : 1 } : {}),
    ...(field.type === 'string' && field.options ? { options: field.options.filter(option => option.available).map(option => ({ label: option.name, value: option.id })) } : {}),
  }));
  const visibleConfig = (value: ConfigValues) => style ? style.read(value) : Object.fromEntries(options.map(([key, field]) => [key, value[key] ?? field.default]));
  const defaultBackgroundConfigKey = item.manifest.modules[0]?.uiSlots?.find(spec =>
    spec.view === 'default-background' && spec.rendererIds?.includes(style?.id ?? id))?.configKey;
  return {
    defaultBackgroundConfigKey,
    expandedSettings: style?.expandedSettings,
    coverThumbnail: presentation?.coverThumbnail,
    thumbnailAccent: presentation?.thumbnailAccent,
    animationFields: presentation?.animationFields,
    id: style?.id ?? id, name: style?.name ?? name, description: name, ownsSurface: true,
    thumbnailUrl: style?.thumbnailUrl ?? (presentation?.thumbnailWebp ? `data:image/webp;base64,${presentation.thumbnailWebp}` : undefined),
    previewComponent: markRaw(defineComponent({
      props: { readPreview: { type: Function as PropType<(canReadCover: boolean) => import('../../../packages/plugin-contracts/src/lyrics-style').LyricsStyleSnapshot>, required: true } },
      setup(props) {
        return () => h('div', { style: style?.fillPreview ? { height: '100%' } : edgeToEdge ? undefined : {
          boxSizing: 'border-box',
          padding: '18px clamp(28px, 5vw, 72px) calc(var(--player-height, 78px) + 8px)',
        } }, [h(PackagePage, {
          pluginId: id, expectedRevision: item.revision, readLyrics: (canReadCover: boolean) => {
            const snapshot = props.readPreview(canReadCover);
            return { ...snapshot, variant: style?.variant, preview: true };
          }, preview: true,
        })]);
      },
    })),
    imageSettings: style?.imageControls?.length ? { packageId: id, styleKey: style.storageKey, controls: style.imageControls } : undefined,
    configSchema: { fields: style?.fields ?? fields }, defaultConfig: style?.defaults ?? Object.fromEntries(options.map(([key, field]) => [key, field.default])),
    packageConfig: configSchema ? {
      async read() { return visibleConfig((await getHostPluginConfig(ctx, item)).value); },
      async write(config: PluginConfig) {
        const snapshot = await getHostPluginConfig(ctx, item);
        const value = style ? style.write(snapshot.value, config) : { ...snapshot.value };
        for (const [key] of style ? [] : options) {
          const next = config[key];
          if (typeof next === 'string' || typeof next === 'number' || typeof next === 'boolean') value[key] = next;
        }
        return visibleConfig((await saveHostPluginConfig(ctx, item, snapshot, value)).value);
      },
    } : undefined,
    component: markRaw(defineComponent({
      props: {
        context: { type: Object as PropType<LyricsRendererContext>, required: true },
      },
      setup(props) {
        const player = usePlayerStore();
        const appearance = useLyricsAppearance();
        const resolveLyrics = async (source: string) => {
          const track = player.currentTrack;
          if (!track || queueSourceKey(track) !== source) throw { code: 'CONFLICT' };
          let lyrics = normalizeTrackLyrics(track);
          if (!lyrics && isRemoteTrack(track)) {
            const remote = findPluginTrackForQueueTrack(track, { searchResults: [] });
            const sources = ctx.get('mono.sources') as CoreSources | undefined;
            if (remote && sources) {
              lyrics = await getPluginLyricsMetadata(sources, remote, {
                providerId: remote.providerId, sourceId: remote.id,
              });
            }
          } else if (!lyrics) {
            const local = ctx.get('mono.local-lyrics-ui') as LocalLyricsSource | undefined;
            lyrics = await local?.resolve(track) ?? null;
          }
          if (!player.currentTrack || queueSourceKey(player.currentTrack) !== source) return null;
          const variant = selectTrackLyricsVariant(lyrics);
          return variant ? { content: variant.content, format: variant.format } : null;
        };
        const rendererLines = computed(() => props.context.lines);
        const subtitleTracks = computed(() => props.context.subtitleTracks);
        const snapshotLines = computed(() => rendererLines.value.map(({ text, time, words }) => ({ text, time, ...(style?.subtitleTracks ? matchSubtitleTracks(time, subtitleTracks.value) : {}), words: words?.map(({ text, time, duration }) => ({ text, time, duration })) })));
        const readLyrics = (canReadCover: boolean) => {
          const { title, artist, album, currentTime, duration, isPlaying, activeLyricIndex, lyricTimeOffset, playbackSpeed, isLoading } = props.context;
          return { background: lyricsBackgroundState(appearance.settings.value, appearance.mediaFor(appearance.settings.value.backgroundMode).wallpaperProjectId), variant: style?.variant, source: canReadCover && player.currentTrack ? queueSourceKey(player.currentTrack) : undefined, title, artist, album, currentTime, duration, isPlaying, activeLyricIndex, lyricTimeOffset,
            playbackSpeed, lyricsPending: isLoading,
            cover: canReadCover ? props.context.coverUrl : null,
            associatedArtwork: canReadCover ? player.currentTrack?.associatedArtwork ?? null : null,
            typography: {
              fontFamily: fontFamily(appearance.settings.value.font, appearance.settings.value.customFont),
              fontSize: props.context.fontSize,
              fontScale: appearance.settings.value.fontScale,
              fontWeight: appearance.settings.value.fontWeight,
              opacity: appearance.settings.value.opacity,
              color: props.context.palette.base,
              highlight: props.context.palette.highlight,
              glow: props.context.palette.glow,
            },
            lines: snapshotLines.value };
        };
        return () => h(LyricsRendererSurface, {
          context: props.context,
          edgeToEdge,
        }, { default: () => h('div', { style: {
          height: edgeToEdge ? '100%' : 'calc(100% - var(--lyrics-player-bar-cover-height, 72px))',
        } }, [h(PackagePage, {
          pluginId: id, expectedRevision: item.revision,
          readLyrics, resolveLyrics,
          onFailed: (cause: unknown) => {
            const message = (cause as { message?: unknown } | null)?.message;
            throw new Error(typeof message === 'string' ? `第三方歌词样式加载失败：${message}` : '第三方歌词样式加载失败', { cause });
          },
        })]) });
      },
    })),
  };
}

function backgroundFor(ctx: Context, item: HostPackage) {
  const PackagePage = withPluginContext(PluginPackagePage, ctx);
  const { id, name, configSchema } = item.manifest;
  return {
    id, name, isolated: true,
    numberOptions: numericBackgroundOptions(configSchema),
    component: markRaw(defineComponent({
      name: 'ExternalLyricsBackground',
      // Lyrics appearance attrs are not page launch flags.
      inheritAttrs: false,
      props: {
        coverUrl: { type: String, default: null },
        inPlayer: { type: Boolean, default: true },
        paused: Boolean,
        options: { type: Object as PropType<Record<string, number>>, required: true },
      },
      setup(props) {
        const failed = ref(false);
        const readBackground = (canReadCover: boolean) => ({
          cover: canReadCover ? props.coverUrl : null,
          isPlaying: !props.paused,
          options: props.options,
        });
        return () => h('div', {
          class: 'external-lyrics-background',
          style: { position: 'absolute', inset: 0, background: 'radial-gradient(ellipse at 28% 20%, #32415a, #182234 60%, #111a29)' },
        }, failed.value ? undefined : h(PackagePage, {
          pluginId: id, expectedRevision: item.revision,
          readBackground, settings: false, preview: !props.inPlayer, hideLoading: true,
          onFailed: (cause: unknown) => {
            failed.value = true;
            console.warn('第三方歌词背景加载失败，已使用备用背景', { pluginId: id, preview: !props.inPlayer }, cause);
          },
        }));
      },
    })),
  };
}

export function observeExternalLyricsRenderers(ctx: Context) {
  const entries = new Map<string, { revision: string; remove: () => void }>();
  const backgrounds = new Map<string, { revision: string; remove: () => void }>();
  let generation = 0;
  async function refresh() {
    const request = ++generation;
    try {
      const packages = await listHostPackages(ctx);
      if (request !== generation) return;
      const wantedBackgrounds = externalLyricsBackgrounds(packages);
      for (const [id, entry] of backgrounds) {
        if (wantedBackgrounds.get(id)?.revision === entry.revision) continue;
        entry.remove();
        backgrounds.delete(id);
      }
      for (const [id, item] of wantedBackgrounds) {
        if (backgrounds.has(id) || lyricsBackgrounds.has(id)) continue;
        backgrounds.set(id, { revision: item.revision, remove: registerLyricsBackground(backgroundFor(ctx, item)) });
      }
      const wanted = new Map(packages.filter(item => item.trust !== 'builtin' && item.desired === 'enabled'
        && item.dataVersion === item.manifest.dataVersion && item.manifest.modules.length === 1
        && ['playback.read', 'lyrics.read'].every(permission => item.grants.includes(permission))
        && item.manifest.modules[0].runtime === 'isolated-web' && item.manifest.modules[0].lyricsRenderer === true)
        .map(item => [item.manifest.id, item]));
      for (const [id, entry] of entries) {
        if (wanted.get(id)?.revision === entry.revision) continue;
        entry.remove();
        entries.delete(id);
      }
      for (const [id, item] of wanted) {
        if (entries.has(id)) continue;
        const declared = item.manifest.modules[0]?.lyricsStyles;
        const styles = packageLyricsStyles(declared ?? []);
        const renderers = styles.length ? styles.map(style => rendererFor(ctx, item, style)) : [rendererFor(ctx, item)];
        const remove = renderers.filter(renderer => !getLyricsRenderer(renderer.id)).map(renderer => registerLyricsRenderer(renderer));
        entries.set(id, { revision: item.revision, remove: () => remove.forEach(dispose => dispose()) });
      }
    } catch (error) {
      if (request === generation) console.warn('无法刷新第三方歌词样式', error);
    }
  }
  const stop = ctx.on('mono/plugins/catalog-changed', () => { void refresh(); });
  void refresh();
  return () => {
    generation++;
    stop();
    for (const entry of entries.values()) entry.remove();
    entries.clear();
    for (const entry of backgrounds.values()) entry.remove();
    backgrounds.clear();
  };
}

