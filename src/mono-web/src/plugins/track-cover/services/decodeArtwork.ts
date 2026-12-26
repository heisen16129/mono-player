export function decodeArtwork(url: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let finished = false;
    function finish(error?: unknown) {
      if (finished) return;
      finished = true;
      image.onload = image.onerror = null;
      signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    }
    function abort() { finish(new DOMException('Artwork loading cancelled', 'AbortError')); image.src = ''; }
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    image.onerror = () => finish(new Error('Artwork image failed to load'));
    image.onload = () => { void image.decode().then(() => finish(), finish); };
    image.src = url;
  });
}
