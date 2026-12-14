import { BackgroundRender, MeshGradientRenderer } from '@applemusic-like-lyrics/core';
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect';
import { artworkUrlDataUrl } from '../../../src/platform/images';
import type { LyricsBackgroundSnapshot } from '../../../src/plugin-host/pages/lyricsSnapshot';

async function start() {
  const client = await connectPageHost();
  const coverLayer = document.createElement('div');
  coverLayer.className = 'cover-fallback';
  coverLayer.setAttribute('aria-hidden', 'true');
  document.body.append(coverLayer);
  let renderer: BackgroundRender<MeshGradientRenderer> | undefined;
  try {
    renderer = BackgroundRender.new(MeshGradientRenderer);
    const canvas = renderer.getElement();
    // AMLL Core defaults to z-index:-1. A positioned, opaque fallback would
    // otherwise hide the mesh even while its animation is running correctly.
    canvas.classList.add('amll-mesh');
    canvas.style.zIndex = '1';
    document.body.append(canvas);
  } catch (error) {
    console.warn('AMLL mesh unavailable; using cover background', error);
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let closed = false;
  let cover: string | null = null;
  let coverRequest: AbortController | undefined;
  let textures = Promise.resolve();
  let playing = false;
  let speed = .2;
  let receivedUpdate = false;

  function sync() {
    const still = !playing || motion.matches;
    renderer?.setFlowSpeed(still ? 0 : speed);
    renderer?.setStaticMode(still);
  }

  function stop() {
    if (closed) return;
    closed = true;
    coverRequest?.abort();
    motion.removeEventListener('change', sync);
    renderer?.dispose();
    coverLayer.remove();
    client.close(); // The host removes this page's watcher when the port closes.
  }

  async function updateCover(source: string | null) {
    coverRequest?.abort();
    const request = new AbortController();
    coverRequest = request;
    const current = () => !closed && !request.signal.aborted && coverRequest === request;
    try {
      const image = source ? new Image() : null;
      if (image && source) {
        const dataUrl = await artworkUrlDataUrl(source, request.signal);
        if (!current()) return;
        if (!dataUrl) throw new Error('Cover image data is unavailable');
        image.src = dataUrl;
        await image.decode();
      }
      if (!current()) return;
      // The same decoded cover also keeps the background on-theme while the mesh
      // warms up, or when this WebView cannot render it. No second HTTP read.
      coverLayer.replaceChildren(...(image ? [image] : []));
      const work = textures.then(async () => {
        if (!current() || !renderer) return;
        await renderer.setAlbum(image ?? '');
      });
      textures = work.catch(() => {});
      await work;
    } catch (error) {
      if (current()) console.warn('AMLL cover update failed', error);
    }
  }

  function apply(next: LyricsBackgroundSnapshot) {
    if (closed) return;
    const nextSpeed = next.options.speed ?? .2;
    if (playing !== next.isPlaying || speed !== nextSpeed) {
      playing = next.isPlaying;
      speed = nextSpeed;
      sync();
    }
    if (cover === next.cover) return;
    cover = next.cover; // Record the attempt once even if this cover cannot be decoded.
    void updateCover(cover);
  }

  client.onClose?.(stop);
  window.addEventListener('pagehide', stop, { once: true });
  motion.addEventListener('change', sync);
  sync();
  try {
    const subscription = await client.subscribe('lyrics.background.changed', event => {
      receivedUpdate = true;
      apply(event as LyricsBackgroundSnapshot);
    });
    if (!receivedUpdate && !closed) apply(subscription.initial as LyricsBackgroundSnapshot);
  } catch (error) {
    if (!closed) console.warn('AMLL background subscription unavailable', error);
  }
}

void start().catch(console.warn);
