import { withPluginContext } from '../remote-client/vue';
import { defineComponent, h, markRaw, shallowRef, watch, type PropType } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../ui-plugin-manager/events';
import type { ConfigValues } from '../../../packages/plugin-contracts/src/config';
import type { LyricsRendererContext, LyricsRendererPlugin } from '../../types/lyricsRenderer';
import type { PluginConfig, PluginConfigField } from '../../types/plugin';
import type { PlayerDockController } from '../../types/playerDockController';
import { listHostPackages, type HostPackage } from '../../services/pluginHostPackages';
import { getHostPluginConfig, saveHostPluginConfig } from '../../services/pluginHostConfig';
import { registerLyricsRenderer, getLyricsRenderer } from '../../lyrics-renderers/registry';
import PluginPackagePage from '../../components/plugins/PluginPackagePage.vue';
import { matchSubtitleTracks } from './subtitleTracks';
import LyricsRendererSurface from './components/LyricsRendererSurface.vue';
import { useLyricsColors } from '../../composables/useLyricsColors';
import { useLyricsAppearance } from '../../composables/useLyricsAppearance';
import { fontFamily } from './appearance';
import { lyricsBackgroundState } from './lyricsBackgroundState';
import { packageLyricsStyles } from './packageLyricsStyles';

function rendererFor(ctx: Context, item: HostPackage, style?: ReturnType<typeof packageLyricsStyles>[number]): LyricsRendererPlugin {
  const PackagePage = withPluginContext(PluginPackagePage, ctx);
  const { id, name, configSchema } = item.manifest;
  const presentation = item.manifest.modules[0]?.lyricsPresentation;
  const edgeToEdge = style?.edgeToEdge ?? presentation?.edgeToEdge ?? false;
  const options = Object.entries(configSchema?.fields ?? {}).filter(([, field]) => field.type !== 'string' || !field.secret);
  const fields: PluginConfigField[] = options.map(([key, field]) => ({
    key, label: field.title, defaultValue: field.default,
    type: field.type === 'boolean' ? 'switch' : field.type === 'number' ? 'number' : field.enum ? 'select' : 'text',
    ...(field.type === 'number' ? { min: field.minimum, max: field.maximum,
      step: [field.minimum, field.maximum, field.default].some(value => value !== undefined && !Number.isInteger(value)) ? .01 : 1 } : {}),
    ...(field.type === 'string' && field.enum ? { options: field.enum.map(value => ({ label: value, value })) } : {}),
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
    thumbnailUrl: style?.thumbnailUrl,
    previewComponent: markRaw(defineComponent({
      props: { readPreview: { type: Function as PropType<(canReadCover: boolean) => import('../../../packages/plugin-contracts/src/lyrics-style').LyricsStyleSnapshot>, required: true } },
      setup(props) {
        return () => h('div', { style: style?.fillPreview ? { height: '100%' } : edgeToEdge ? undefined : {
          boxSizing: 'border-box',
          padding: '18px clamp(28px, 5vw, 72px) calc(var(--player-height, 78px) + 8px)',
        } }, [h(PackagePage, {
          pluginId: id, expectedRevision: item.revision, readLyrics: (canReadCover: boolean) => {
            const snapshot = props.readPreview(canReadCover);
            return { ...snapshot, variant: style?.variant };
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
        playerDockController: Object as PropType<PlayerDockController | null>,
      },
      setup(props) {
        const appearance = useLyricsAppearance();
        const colors = useLyricsColors(true);
        const cover = shallowRef<string | null>(null);
        if (item.grants.includes('files.read')) watch(() => props.context.coverUrl, (url, _, cleanup) => {
          cover.value = null;
          if (!url) return;
          const controller = new AbortController();
          cleanup(() => controller.abort());
          void (async () => {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) return;
            const image = await createImageBitmap(await response.blob());
            try {
              if (controller.signal.aborted) return;
              const canvas = document.createElement('canvas');
              const scale = Math.min(1, 384 / Math.max(image.width, image.height));
              canvas.width = Math.max(1, Math.round(image.width * scale));
              canvas.height = Math.max(1, Math.round(image.height * scale));
              canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
              cover.value = canvas.toDataURL('image/jpeg', .78);
            } finally { image.close(); }
          })().catch(() => {});
        }, { immediate: true });
        const readLyrics = (canReadCover: boolean) => {
          const { title, artist, album, currentTime, duration, isPlaying, activeLyricIndex, lyricTimeOffset, lines } = props.context;
          return { background: lyricsBackgroundState(appearance.settings.value, appearance.mediaFor(appearance.settings.value.backgroundMode).wallpaperProjectId), variant: style?.variant, title, artist, album, currentTime, duration, isPlaying, activeLyricIndex, lyricTimeOffset,
            cover: canReadCover ? cover.value : null,
            typography: {
              fontFamily: fontFamily(appearance.settings.value.font, appearance.settings.value.customFont),
              fontSize: props.context.fontSize,
              fontScale: appearance.settings.value.fontScale,
              fontWeight: appearance.settings.value.fontWeight,
              opacity: appearance.settings.value.opacity,
              color: colors.base.value,
              highlight: colors.highlight.value,
              glow: colors.glow.value,
            },
            lines: lines.map(({ text, time, words }) => ({ text, time, ...(style?.subtitleTracks ? matchSubtitleTracks(time, props.context.subtitleTracks) : {}), words: words?.map(({ text, time, duration }) => ({ text, time, duration })) })) };
        };
        return () => h(LyricsRendererSurface, {
          context: props.context, playerDockController: props.playerDockController,
          windowBackgroundOpacity: props.context.background.windowOpacity,
          edgeToEdge,
        }, { default: () => h('div', { style: {
          height: edgeToEdge ? '100%' : 'calc(100% - var(--lyrics-player-bar-cover-height, 72px))',
        } }, [h(PackagePage, {
          pluginId: id, expectedRevision: item.revision,
          readLyrics,
          onFailed: (cause: unknown) => {
            const message = (cause as { message?: unknown } | null)?.message;
            throw new Error(typeof message === 'string' ? `第三方歌词样式加载失败：${message}` : '第三方歌词样式加载失败', { cause });
          },
        })]) });
      },
    })),
  };
}

export function observeExternalLyricsRenderers(ctx: Context) {
  const entries = new Map<string, { revision: string; remove: () => void }>();
  let generation = 0;
  async function refresh() {
    const request = ++generation;
    try {
      const packages = await listHostPackages(ctx);
      if (request !== generation) return;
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
  const stop = ctx.on('mono/plugins/runtime-changed', () => { void refresh(); });
  void refresh();
  return () => {
    generation++;
    stop();
    for (const entry of entries.values()) entry.remove();
    entries.clear();
  };
}

