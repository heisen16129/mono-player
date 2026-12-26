import { Disc3, Download, Gauge, Heart, House, Keyboard, ListMusic, Maximize, MessageSquareText, Music2, Pause, Play, Plug, Search, Settings, Shirt, SkipBack, SkipForward, SlidersHorizontal, Timer, UserRound, Volume2 } from '@lucide/vue';
import type { Component } from 'vue';

const icons: Readonly<Partial<Record<string, Component>>> = {
  home: House,
  search: Search,
  music: Music2,
  album: Disc3,
  artist: UserRound,
  heart: Heart,
  download: Download,
  plug: Plug,
  settings: Settings,
  keyboard: Keyboard,
  theme: Shirt,
  queue: ListMusic,
  lyrics: MessageSquareText,
  equalizer: SlidersHorizontal,
  play: Play,
  pause: Pause,
  next: SkipForward,
  previous: SkipBack,
  volume: Volume2,
  speed: Gauge,
  timer: Timer,
  fullscreen: Maximize,
};

export function keyLauncherFunctionIcon(name?: string) {
  return name && Object.hasOwn(icons, name) ? icons[name] : undefined;
}
