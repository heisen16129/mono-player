/// <reference types="vite/client" />
import './styles.css';
import markup from './stage.html?raw';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';
import manifest from '../manifest.json';
import { createLyricsView } from './components/lyrics.mjs';
import { applyMessage, createState, lyricTime } from './state.mjs';

export const defaults = Object.fromEntries(Object.entries(manifest.configSchema.fields).map(([key, field]) => [key, field.default]));
export type Options = { coverPercent: number; fanAngle: number; lineGap: number; inactiveOpacity: number; blur: boolean; scale: boolean; showCover: boolean };

export function mountFanStage(root: HTMLElement, seek?: (seconds: number) => void) {
  root.classList.add('fanlyrics-root');
  root.innerHTML = markup;
  const events = new AbortController();
  const get = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const stage = get('.betterlyrics');
  const image = root.querySelector<HTMLImageElement>('.cover')!;
  const state = createState();
  let options = defaults as Options;
  let snapshot: LyricsStyleSnapshot | undefined;
  let frame = 0;
  const lyrics = createLyricsView({ get, scroll: get('.lyrics-scroll'), empty: get('.empty') }, state, {
    player: { seek: (seconds: number) => seek?.(seconds) },
  }, events.signal);

  function configure() {
    const typography = snapshot?.typography;
    const size = (typography?.fontSize ?? 40) * (typography?.fontScale ?? 1);
    Object.assign(state.config, options, { lyricStyle: 'fan', alignment: 'left', glow: false, float: false, fontSize: size });
    stage.classList.toggle('no-cover', !options.showCover);
    const coverPercent = Math.max(20, Math.min(70, Number(options.coverPercent) || 42));
    stage.style.setProperty('--cover-percent', `${coverPercent}%`);
    const inactiveOpacity = Number.isFinite(options.inactiveOpacity) ? options.inactiveOpacity : defaults.inactiveOpacity;
    stage.style.setProperty('--fan-inactive-opacity', String(Math.max(0, Math.min(100, inactiveOpacity)) / 100));
    stage.style.fontFamily = typography?.fontFamily ?? '';
    stage.style.setProperty('--lyric-weight', String(typography?.fontWeight ?? 700));
    stage.style.setProperty('--lyric-opacity', String(typography?.opacity ?? 1));
    lyrics.configure();
  }

  function schedule() {
    if (!frame && !events.signal.aborted) frame = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    frame = 0;
    if (lyrics.tick(lyricTime(state, now), now) || state.playback.isPlaying) schedule();
  }
  stage.addEventListener('wheel', schedule, { passive: true, signal: events.signal });
  stage.addEventListener('touchmove', schedule, { passive: true, signal: events.signal });
  stage.addEventListener('click', schedule, { signal: events.signal });
  stage.addEventListener('keydown', schedule, { signal: events.signal });
  image.addEventListener('error', () => { image.hidden = true; }, { signal: events.signal });
  function update(next: LyricsStyleSnapshot) {
    const now = performance.now();
    const trackKey = JSON.stringify([next.title, next.artist, next.album, next.duration]);
    if (trackKey !== state.trackKey) {
      applyMessage(state, { type: 'track', trackKey, activeTrack: { duration: next.duration } }, now);
      get('h1').textContent = next.title;
      get('.artist').textContent = next.artist;
      get('.album').textContent = next.album;
    }
    if (snapshot?.cover !== next.cover) {
      image.hidden = !next.cover;
      if (next.cover) image.src = next.cover;
      else image.removeAttribute('src');
    }
    const typographyChanged = JSON.stringify(snapshot?.typography) !== JSON.stringify(next.typography);
    snapshot = next;
    applyMessage(state, { type: 'playback', playback: { currentTime: next.currentTime, isPlaying: next.isPlaying } }, now);
    Object.assign(state.ui, {
      lyricTimeOffset: next.lyricTimeOffset, lyricColor: next.typography?.color,
      lyricHighlightColor: next.typography?.highlight, lyricGlowColor: next.typography?.glow,
      emptyMessage: '暂无歌词',
    });
    if (applyMessage(state, { type: 'lyrics', trackKey, lines: next.lines }, now) === 'lyrics') lyrics.render();
    if (typographyChanged) configure();
    lyrics.status();
    schedule();
  }

  function configureOptions(config: Partial<Options>) {
    options = { ...defaults, ...config } as Options;
    configure();
    schedule();
  }

  function status(message: string) {
    if (state.lines.length) return;
    state.ui.emptyMessage = message;
    lyrics.status();
  }

  configure();
  return { update, configureOptions, status, destroy() {
    events.abort();
    cancelAnimationFrame(frame);
    lyrics.destroy();
    root.replaceChildren();
  } };
}
