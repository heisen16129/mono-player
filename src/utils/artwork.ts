import type { Track } from '../types/music';
import { imageDisplaySource } from '../platform/resources';

export function trackArtworkSource(track: Pick<Track, 'artwork'> | null | undefined) {
  return track?.artwork ?? null;
}

export function artworkDisplaySrc(url: string | null | undefined) {
  return imageDisplaySource(url);
}

export function filePathToArtworkUrl(path: string) {
  let normalizedPath = path.trim().replace(/\\/g, '/');
  if (!normalizedPath) return '';
  if (normalizedPath.startsWith('//?/UNC/')) normalizedPath = `//${normalizedPath.slice(8)}`;
  else if (normalizedPath.startsWith('//?/')) normalizedPath = normalizedPath.slice(4);
  if (/^[a-z]+:\/\//i.test(normalizedPath)) return normalizedPath;
  const url = new URL('file:///');
  if (normalizedPath.startsWith('//')) {
    const slash = normalizedPath.indexOf('/', 2);
    if (slash < 0) return '';
    url.hostname = normalizedPath.slice(2, slash); url.pathname = normalizedPath.slice(slash);
  } else url.pathname = normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`;
  return url.href;
}

export function usableArtworkDisplaySrc(url: string | null | undefined, failedUrls?: Set<string>) {
  const displayUrl = artworkDisplaySrc(url);
  if (!displayUrl || failedUrls?.has(displayUrl)) return '';
  return displayUrl;
}

export function artworkBlobDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(typeof reader.result === 'string' ? reader.result : ''));
    reader.addEventListener('error', () => reject(reader.error ?? new Error('封面转换失败')));
    reader.readAsDataURL(blob);
  });
}

export async function artworkUrlDataUrl(url: string) {
  const source = artworkDisplaySrc(url);
  if (!source) return '';
  if (/^data:image\//i.test(source)) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error(`封面读取失败：${response.status}`);
  const blob = await response.blob();
  if (blob.type && !blob.type.toLowerCase().startsWith('image/')) {
    throw new Error(`封面格式无效：${blob.type}`);
  }
  return artworkBlobDataUrl(blob);
}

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
    source = await artworkUrlDataUrl(display) || display;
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
