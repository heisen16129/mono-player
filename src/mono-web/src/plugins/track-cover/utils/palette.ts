import { artworkDisplaySrc } from '../../../platform/images';

function loadArtworkImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener('error', () => reject(new Error('封面图片加载失败')), { once: true });
    image.src = source;
  });
}

function artworkDataBlob(source: string) {
  const separator = source.indexOf(',');
  if (separator < 0) throw new Error('封面数据格式无效');
  const [type, ...parameters] = source.slice(5, separator).split(';');
  const data = source.slice(separator + 1);
  const bytes = parameters.includes('base64') ? Uint8Array.from(atob(data), character => character.charCodeAt(0)) : decodeURIComponent(data);
  return new Blob([bytes], { type });
}

async function sampleArtwork(url: string) {
  const display = artworkDisplaySrc(url);
  if (!display) return '';
  let objectUrl: string | undefined;
  if (/^data:image\//i.test(display)) {
    objectUrl = URL.createObjectURL(artworkDataBlob(display));
  } else if (!display.startsWith('blob:')) {
    try {
      const response = await fetch(display);
      if (response.ok) {
        const blob = await response.blob();
        if (!blob.type || blob.type.startsWith('image/')) objectUrl = URL.createObjectURL(blob);
      }
    } catch {
      // Web or in-memory images may still be sampled directly.
    }
  }

  try {
    const image = await loadArtworkImage(objectUrl ?? display);
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 48;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return '';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    return btoa(String.fromCharCode(...pixels));
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export type ArtworkPaletteResolver = (pixels: string) => Promise<string[]>;

export async function artworkColorPalette(url: string, resolve: ArtworkPaletteResolver, limit = 4) {
  const pixels=await sampleArtwork(url);
  return pixels ? (await resolve(pixels)).slice(0,Math.max(0,limit)) : [];
}

export function artworkDominantColor(url: string, resolve: ArtworkPaletteResolver) {
  return artworkColorPalette(url,resolve,1).then(colors=>colors[0] || '');
}
