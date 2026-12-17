import './storage';
import 'pixi.js/unsafe-eval';
import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { motionValue, useAnimationFrame } from 'framer-motion';
import '@folia/i18n/config';
import '@folia/index.css';
import { backgroundConfig } from './backgroundConfig';
import VisualizerRenderer from '@folia/components/visualizer/VisualizerRenderer';
import { parseSubtitleOverlayLayout } from '@folia/utils/lyrics/subtitleOverlayLayout';
import { fontFamily, type FontChoice } from '../../src/plugins/lyrics-renderers/appearance';
import type { Line } from '@folia/types';
import { getVisualizerTuning, type VisualizerTuningBundle } from '@folia/components/visualizer/tuningRegistry';
import { normalizeLyricRenderOverride } from '@folia/utils/lyricRenderQuality';
import { connectPageHost } from '../../src/plugin-host/isolated-page/connect';
import { createPluginConfig } from '../../src/plugins/plugin-config/client';
import { createSpectrumSubscription } from '../../src/plugins/playback/spectrumSubscription';
import type { PlaybackState } from '../../packages/plugin-contracts/src/playback-events';
import { spectrumByte, vocalBandLevel } from './spectrumPresentation';
import { connectCanvasImages, readCanvasImages, type CanvasImage } from './canvasImages';
import { readNebbiaGroups } from './nebbiaGroups';
import { applyCompoundTuning } from './compoundTuning';
import { useDrumClock } from './drumEffects';
import type { ConfigValues } from '../../packages/plugin-contracts/src/config';
import type { LyricsStyleSnapshot } from '../../packages/plugin-contracts/src/lyrics-style';
import './stage.css';
import catalog from './styles.json';
import { styleConfig } from './styleConfig';
import { activeLineAt, createLyricsFeed } from './lyricsFeed';

let requestedStyle = 'classic';
let usesPortrait = requestedStyle === 'monet';
let usesCappellaAssets = requestedStyle === 'cappella';
let usesNebbiaGroups = requestedStyle === 'nebbia';
let tuningAdapter = getVisualizerTuning(requestedStyle);
let seek: ((seconds: number) => void) | undefined;
let levels: readonly number[] = [];
let bins = new Uint8Array(0);
let vocalLevel: number | undefined;
const emptyBins = new Uint8Array(0);

type CanvasStorage = Awaited<ReturnType<typeof connectCanvasImages>>;
function FoliaStage({ snapshot, config, canvasStorage, playbackPosition }: {
  snapshot: LyricsStyleSnapshot; config: ConfigValues; canvasStorage: CanvasStorage | undefined; playbackPosition: () => number;
}) {
  const useDefaultBackground = config.useStyleDefaultBackground === true;
  const { title, artist, album, cover, duration, typography, isPlaying, lyricTimeOffset } = snapshot;
  const track = snapshot.source ?? JSON.stringify([title, artist, album]);
  const tickDrums = useDrumClock(requestedStyle, track, config);
  const canvasImages = useMemo(() => readCanvasImages(config.canvasImages), [config.canvasImages]);
  const assetIds = canvasImages.map(image => image.id).join(',');
  const [canvasAssets, setCanvasAssets] = useState<Array<{ id: string; name: string; url: string; kind?: CanvasImage['kind'] }>>([]);
  const cappellaAssets = useMemo(() => ({
    avatars: canvasAssets.filter(image => image.kind === 'avatar'),
    emojis: canvasAssets.filter(image => image.kind === 'emoji'),
  }), [canvasAssets]);
  useEffect(() => {
    if (!canvasStorage) return;
    let active = true;
    void Promise.allSettled(canvasImages.map(image => canvasStorage.load(image))).then(results => {
      if (active) setCanvasAssets(results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []));
    });
    return () => { active = false; };
  }, [assetIds, canvasStorage]);
  const visualizerTunings = useMemo(() => {
    if (!tuningAdapter || !Object.keys(config).length) return undefined;
    const { renderScale, antialias, canvasImages: _canvasImages, ...tuning } = config;
    const styleTuning: Record<string, unknown> = { ...tuning };
    applyCompoundTuning(requestedStyle, styleTuning);
    const native = JSON.parse(String(config.nativeTuning ?? '{}')) as Record<string, unknown>;
    for (const [key, value] of Object.entries(native)) {
      if (value && typeof value === 'object') styleTuning[key] = value;
    }
    if (usesNebbiaGroups && !useDefaultBackground) styleTuning.behind = 'backdrop';
    if (requestedStyle === 'tempera' && canvasStorage) {
      const placements = Array.isArray(styleTuning.layerImages) ? styleTuning.layerImages as Array<Record<string, unknown>> : [];
      styleTuning.layerImages = canvasImages.map(image => ({ ...image, ...placements.find(placement => placement.id === image.id) }));
    }
    if (usesNebbiaGroups) {
      if (typeof styleTuning.appear === 'string') styleTuning.appear = styleTuning.appear.split(',');
      if (typeof styleTuning.fade === 'string') Object.assign(styleTuning, readNebbiaGroups(styleTuning.fade));
    }
    const patch = renderScale === undefined ? styleTuning : {
      ...styleTuning,
      render: normalizeLyricRenderOverride({ scale: Number(renderScale), antialias }),
    };
    const normalized = (usesCappellaAssets ? tuningAdapter.storage?.read(patch) : tuningAdapter.storage?.merge(tuningAdapter.defaults, patch))
      ?? { ...(tuningAdapter.defaults as object), ...patch };
    return { [requestedStyle]: normalized } as VisualizerTuningBundle;
  }, [config, canvasImages, canvasStorage, useDefaultBackground]);
  const theme = useMemo(() => ({
    name: 'Mono', backgroundColor: '#171318',
    primaryColor: typography?.color ?? '#fff',
    accentColor: typography?.highlight ?? '#ffac80',
    secondaryColor: typography?.glow ?? '#ae8a82',
    fontFamilyStack: typography?.fontFamily?.split(',').map(name => name.trim()),
    fontWeight: typography?.fontWeight ?? undefined,
    fontStyle: 'sans' as const, animationIntensity: 'normal' as const,
  }), [JSON.stringify(typography)]);

  const clock = useMemo(() => motionValue(0), []);
  const audioPower = useMemo(() => motionValue(0), []);
  const bands = useMemo(() => ({
    bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0),
  }), []);
  const spectrum = useMemo(() => motionValue(new Uint8Array(0)), []);
  const audioBands = useMemo(() => ({ ...bands, spectrum }), [bands, spectrum]);
  const [activeLine, setActiveLine] = useState(-1);
  const lastActiveLine = useRef(-1);
  const bandValues = useMemo(() => Object.values(bands), [bands]);

  useAnimationFrame(() => {
    const time = playbackPosition();
    clock.set(Math.max(0, time + lyricTimeOffset));
    tickDrums(time, isPlaying);
    spectrum.set(isPlaying ? bins : emptyBins);
    let energy = 0;
    bandValues.forEach((band, index) => {
      const value = isPlaying ? levels[index] : undefined;
      const level = isPlaying && band === bands.vocal && vocalLevel !== undefined
        ? vocalLevel
        : typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) * 255 : 0;
      band.set(level);
      energy += level ** 2;
    });
    audioPower.set(Math.sqrt(energy / bandValues.length));
  });
  useEffect(() => () => {
    clock.destroy();
    audioPower.destroy();
    spectrum.destroy();
    Object.values(bands).forEach(band => band.destroy());
  }, [clock, audioPower, bands, spectrum]);

  // Keep renderer inputs stable when a content push only changes playback or styling.
  const lineKey = useMemo(() => JSON.stringify(snapshot.lines), [snapshot.lines]);
  const lines = useMemo<Line[]>(() => {
    const timed = snapshot.lines.filter(line => line.time !== null);
    return timed.map((line, index) => {
      const startTime = line.time!;
      const endTime = Math.max(startTime + .1, timed[index + 1]?.time ?? duration ?? startTime + 5);
      const words = line.words?.length ? line.words.map((word, wordIndex, all) => ({
        text: word.text, startTime: word.time,
        endTime: word.duration != null ? word.time + word.duration : all[wordIndex + 1]?.time ?? endTime,
      })) : [{ text: line.text, startTime, endTime }];
      return { startTime, endTime, fullText: line.text, translation: line.translation, romanization: line.romanization, words };
    });
  }, [lineKey, duration]);
  useLayoutEffect(() => {
    const update = (time: number) => {
      const index = activeLineAt(lines, time);
      if (index !== lastActiveLine.current) {
        lastActiveLine.current = index;
        setActiveLine(index);
      }
    };
    const time = Math.max(0, playbackPosition() + lyricTimeOffset);
    clock.set(time);
    update(time);
    return clock.on('change', update);
  }, [lines, clock, playbackPosition, lyricTimeOffset]);

  return <>
    {lines.length === 0 ? <div className="stage-status">暂无歌词</div> : <VisualizerRenderer
    mode={requestedStyle}
    background={useDefaultBackground ? undefined : backgroundConfig(snapshot.background)}
    lines={lines}
    currentTime={clock}
    currentLineIndex={activeLine}
    duration={duration ?? undefined}
    seed={track}
    songTitle={title}
    songArtist={artist}
    songAlbum={album}
    coverUrl={cover}
    temperaLayerImageAssets={canvasAssets}
    monetPortraitImage={usesPortrait ? canvasAssets[0] ?? null : null}
    cappellaCustomAvatarImages={cappellaAssets.avatars}
    cappellaCustomEmojiImages={cappellaAssets.emojis}
    paused={!isPlaying}
    audioPower={audioPower}
    audioBands={audioBands}
    lyricsFontScale={typography?.fontScale}
    visualizerOpacity={typography?.opacity}
    showSubtitleTranslation={false}
    hideTranslationSubtitle={!(config.overlaySubtitleEnabled as boolean | undefined)}
    subtitleOverlayLayout={parseSubtitleOverlayLayout((config.overlaySubtitleLayout as string | undefined)) ?? undefined}
    subtitleFontScale={(config.overlaySubtitleScale as number | undefined)}
    subtitleOverlayOpacity={(config.overlaySubtitleOpacity as number | undefined)}
    subtitleOverlayBackground={(config.overlaySubtitleBackground as boolean | undefined)}
    subtitleUpcomingLyricsBlur={(config.overlaySubtitleBlur as boolean | undefined)}
    subtitleTheme={config.overlaySubtitleInheritFont === true ? theme : {
      ...theme,
      fontFamilyStack: (typeof config.overlaySubtitleFont === 'string'
        ? fontFamily(config.overlaySubtitleFont as FontChoice, String(config.overlaySubtitleCustomFont ?? ''))
        : undefined)?.split(',').map(name => name.trim()),
      fontWeight: config.overlaySubtitleAutoWeight === true ? undefined
        : config.overlaySubtitleWeight as number | undefined,
    }}
    onLyricLineSeek={seconds => seek?.(Math.max(0, seconds - lyricTimeOffset))}
    visualizerTunings={visualizerTunings}
    theme={theme}
    />}

  </>;
}

const root = createRoot(document.querySelector('#app')!);
const showStatus = (message: string) => root.render(<div className="stage-status">{message}</div>);
showStatus('正在读取歌词…');

async function start() {
  const client = await connectPageHost();
  let stopped = false;
  let stopSpectrum: (() => void) | undefined;
  let stopDetailedSpectrum: (() => void) | undefined;
  let config: ConfigValues = {};
  let canvasStorage: CanvasStorage | undefined;
  let snapshot: LyricsStyleSnapshot | undefined;
  let initialized = false;
  const feed = createLyricsFeed(client, value => { snapshot = value; if (initialized) draw(); });
  function stop() {
    if (stopped) return;
    stopped = true;
    feed.stop();
    stopSpectrum?.();
    stopDetailedSpectrum?.();
    root.unmount();
    client.close();
  }
  client.onClose?.(stop);
  window.addEventListener('pagehide', stop, { once: true });
  const { permissions, methods } = await client.request<{ permissions: string[]; methods: string[] }>('host.describe', {});
  if (stopped) return;
  try { await feed.start(methods); }
  catch (error) { if (stopped) return; throw error; }
  const initial = snapshot;
  if (stopped) return;
  if (!initial) throw new Error('Missing lyrics content');
  requestedStyle = catalog[initial.variant ?? 0]?.mode ?? 'classic';
  usesPortrait = requestedStyle === 'monet';
  usesCappellaAssets = requestedStyle === 'cappella';
  usesNebbiaGroups = requestedStyle === 'nebbia';
  tuningAdapter = getVisualizerTuning(requestedStyle);
  const pluginConfig = styleConfig(createPluginConfig(client), requestedStyle);
  function draw() {
    if (!stopped && snapshot) root.render(<Suspense fallback={null}><FoliaStage snapshot={snapshot} config={config}
      canvasStorage={canvasStorage} playbackPosition={feed.position} /></Suspense>);
  }
  initialized = true;
  draw();
  if (tuningAdapter) {
    void pluginConfig.watch(next => {
      config = next.value;
      draw();
    }).catch(console.warn);
  }
  const needsDetailedSpectrum = requestedStyle === 'monet' || usesNebbiaGroups;
  void (async () => {
    if (stopped) return;
    if (requestedStyle === 'tempera' || usesPortrait || usesCappellaAssets) void connectCanvasImages(client, permissions, usesPortrait, pluginConfig as Pick<ReturnType<typeof createPluginConfig>, 'get' | 'set'>).then(storage => {
      canvasStorage = storage;
      draw();
    }).catch(console.warn);
    const canSubscribe = !initial.preview && permissions.includes('services.subscribe');
    const canSeek = permissions.includes('services.call') && permissions.includes('playback.control');
    if (!canSubscribe && !canSeek) return;
    const playback = await client.remote.$mount({
      namespace: 'mono.playback-host-service',
      methods: [...(canSeek ? ['seek'] as const : []), ...(canSubscribe ? ['readState'] as const : [])],
      events: canSubscribe ? ['state', 'spectrum'] : [],
    });
    if (canSeek) seek = seconds => { void playback.seek({ seconds }).catch(console.warn); };
    if (!canSubscribe || stopped) return;
    async function subscribe(topic: 'state', listener: (value: unknown) => void) {
      if (stopped) return;
      const subscription = await playback.$subscribe(topic, listener);
      void subscription.done.catch(() => {});
      if (stopped) await subscription.close();
    }
    await subscribe('state', value => {
      const state = value as PlaybackState;
      feed.onState(state);
      if (!state.isPlaying) {
        levels = [];
        bins = emptyBins;
        vocalLevel = undefined;
      }
    }).catch(console.warn);
    if (stopped) return;
    const stateVersion = feed.stateVersion;
    void playback.readState<PlaybackState>({}).then(state => {
      if (feed.stateVersion === stateVersion) feed.onState(state);
    }).catch(console.warn);
    stopSpectrum = createSpectrumSubscription(playback)({ bandCount: 5 }, bands => {
      levels = bands.map(band => band.level);
    });
    if (needsDetailedSpectrum) {
      stopDetailedSpectrum = createSpectrumSubscription(playback)({ bandCount: 128 }, bands => {
        if (usesNebbiaGroups) vocalLevel = vocalBandLevel(bands);
        else bins = Uint8Array.from(bands, band => spectrumByte(band.level));
      });
    }
  })().catch(console.warn);
}

void start().catch(error => {
  showStatus('无法连接 Mono 歌词页');
  console.warn(error);
});

