import { BackgroundRender, MeshGradientRenderer } from '@applemusic-like-lyrics/core';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import type { LyricsBackgroundSnapshot } from '../../../src/plugin-host/pages/lyricsSnapshot';

async function start() {
  const client = await connectPageHost();
  const renderer = BackgroundRender.new(MeshGradientRenderer);
  document.body.append(renderer.getElement());
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let closed = false;
  let timer = 0;
  let cover: string | null = null;
  let playing = false;
  let speed = .2;

  function sync() {
    const still = !playing || motion.matches;
    renderer.setFlowSpeed(still ? 0 : speed);
    renderer.setStaticMode(still);
  }

  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    motion.removeEventListener('change', sync);
    renderer.dispose();
    client.close();
  }

  async function refresh() {
    try {
      const next = await client.request<LyricsBackgroundSnapshot>('lyrics.background.snapshot', {});
      if (closed) return;
      const nextSpeed = next.options.speed ?? .2;
      if (playing !== next.isPlaying || speed !== nextSpeed) {
        playing = next.isPlaying;
        speed = nextSpeed;
        sync();
      }
      if (cover !== next.cover) {
        const image = next.cover ? new Image() : null;
        if (image && next.cover) {
          image.src = next.cover;
          await image.decode();
        }
        if (closed) return;
        // Pass the decoded image directly because the isolated page disallows blob URLs.
        await renderer.setAlbum(image ?? '');
        cover = next.cover;
      }
    } catch (error) {
      if (!closed) console.warn('AMLL background update failed', error);
    } finally {
      if (!closed) timer = window.setTimeout(refresh, 250);
    }
  }

  client.onClose?.(stop);
  window.addEventListener('pagehide', stop, { once: true });
  motion.addEventListener('change', sync);
  sync();
  void refresh();
}
void start().catch(console.warn);
