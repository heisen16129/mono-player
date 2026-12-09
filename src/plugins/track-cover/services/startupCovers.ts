import type { Track } from '../../../types/music';
import { trackArtworkSource } from '../utils/source';
import { usableArtworkDisplaySrc } from '../../../platform/images';

export async function preloadStartupCovers(tracks: Pick<Track, 'artwork'>[]) {
  if (typeof Image === 'undefined') return;
  const sources = new Set(tracks.map(track => usableArtworkDisplaySrc(trackArtworkSource(track))).filter(Boolean));
  await Promise.all([...sources].map(source => new Promise<void>(resolve => {
    const image = new Image();
    const finish = () => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve(); };
    // A missing or unreachable cover must not keep the application on the loading screen.
    const timer = setTimeout(finish, 3000);
    image.onload = finish;
    image.onerror = finish;
    image.src = source;
  })));
}
