import { artworkDisplaySrc } from '../../../platform/images';
import { artworkUrlDataUrl } from '../../../platform/images';

function loadArtworkImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener('error', () => reject(new Error('封面图片加载失败')), { once: true });
    image.src = source;
  });
}

async function sampleArtwork(url: string) {
  const display = artworkDisplaySrc(url);
  if (!display) return '';
  let source = display;
  try {
    if (!display.startsWith('blob:')) source = await artworkUrlDataUrl(display) || display;
  } catch {
    // Web or in-memory images may still be sampled directly.
  }

  const image = await loadArtworkImage(source);
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 48;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return '';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return btoa(String.fromCharCode(...pixels));
}

export type ArtworkPaletteResolver = (pixels: string) => Promise<string[]>;

export async function artworkColorPalette(url: string, resolve: ArtworkPaletteResolver, limit = 4) {
  const pixels=await sampleArtwork(url);
  return pixels ? (await resolve(pixels)).slice(0,Math.max(0,limit)) : [];
}

export function artworkDominantColor(url: string, resolve: ArtworkPaletteResolver) {
  return artworkColorPalette(url,resolve,1).then(colors=>colors[0] || '');
}
