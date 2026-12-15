import type { LyricsPalette } from './currentAppearance';

const name = 'mono.playback-lyrics-palette.v1';
const renewalMs = 15_000;
const expiryMs = 60_000;

type PaletteMessage =
  | { type: 'ready' | 'subscribe' | 'unsubscribe' }
  | { type: 'palette'; colors: LyricsPalette };

function post(channel: BroadcastChannel, message: PaletteMessage) {
  channel.postMessage(message);
}

function validPalette(value: unknown): value is LyricsPalette {
  if (value == null || typeof value !== 'object') return false;
  const colors = value as Record<string, unknown>;
  return ['base', 'highlight', 'glow'].every(key => {
    const color = colors[key];
    return typeof color === 'string' && color.length <= 128 && CSS.supports('color', color);
  });
}

// One main-window producer. The independent desktop window only sends its
// interest and receives colors; no artwork, track identifiers or settings cross.
export function openLyricsPalettePublisher(listener: (active: boolean) => void) {
  const channel = new BroadcastChannel(name);
  let interested = false;
  let colors: LyricsPalette | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(expiry);
    if (interested) { interested = false; listener(false); }
  }
  channel.onmessage = ({ data }) => {
    if (data?.type === 'unsubscribe') { stop(); return; }
    if (data?.type !== 'subscribe') return;
    clearTimeout(expiry);
    const alreadyInterested = interested;
    expiry = setTimeout(stop, expiryMs);
    if (!alreadyInterested) { interested = true; listener(true); }
    if (colors) post(channel, { type: 'palette', colors });
  };
  post(channel, { type: 'ready' });
  return {
    publish(value: LyricsPalette | undefined) {
      if (value && colors && value.base === colors.base && value.highlight === colors.highlight && value.glow === colors.glow) return;
      colors = value;
      if (interested && value) post(channel, { type: 'palette', colors: value });
    },
    close() { stop(); channel.close(); },
  };
}

export function subscribeToLyricsPalette(receive: (colors: LyricsPalette) => void) {
  const channel = new BroadcastChannel(name);
  const request = () => post(channel, { type: 'subscribe' });
  channel.onmessage = ({ data }) => {
    if (data?.type === 'ready') request();
    if (data?.type === 'palette' && validPalette(data.colors)) receive(data.colors);
  };
  request();
  const renewal = setInterval(request, renewalMs);
  let active = true;
  function close() {
    if (!active) return;
    active = false;
    clearInterval(renewal);
    window.removeEventListener('pagehide', close);
    post(channel, { type: 'unsubscribe' });
    channel.close();
  }
  window.addEventListener('pagehide', close);
  return close;
}
