import { imageDisplaySource } from './resources';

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

export async function artworkUrlDataUrl(url: string, signal?: AbortSignal) {
  const source = artworkDisplaySrc(url);
  if (!source) return '';
  if (/^data:image\//i.test(source)) return source;
  const response = await fetch(source, { signal });
  if (!response.ok) throw new Error(`封面读取失败：${response.status}`);
  const blob = await response.blob();
  if (blob.type && !blob.type.toLowerCase().startsWith('image/')) {
    throw new Error(`封面格式无效：${blob.type}`);
  }
  return artworkBlobDataUrl(blob);
}
