/** Resource address rules belong to the carrier, not image components. */
export function imageDisplaySource(source: string | null | undefined) {
  const value = source?.trim();
  if (!value) return '';
  if (/^https?:/i.test(value)) {
    try { return new URL(value).hostname.toLowerCase().replace(/\.$/, '') === 'asset.localhost' ? '' : value; } catch { return ''; }
  }
  return /^(mono-image:\/\/localhost\/|data:image\/|blob:|\/assets\/|\/api\/mono\/resource\/)/i.test(value) ? value : '';
}

export function isThumbnailResource(source: string) {
  return /cover-thumbnails|cover%2dthumbnails|[?&]variant=thumbnail(?:&|$)/i.test(source);
}

export function versionedImageSource(source: string, version?: number | null) {
  if (!version || !/^(?:https?:\/\/mono-image\.localhost\/|mono-image:\/\/localhost\/)cover-(?:originals|thumbnails)\//i.test(source)) return source;
  const address = new URL(source);
  address.searchParams.set('monoCoverVersion', String(version));
  return address.href;
}

export function requiresImageProxy(source: string, base: string) {
  const address = new URL(source, base);
  return /^https?:$/.test(address.protocol) && address.hostname !== 'mono-image.localhost'
    && address.origin !== new URL(base).origin && address.hostname !== '127.0.0.1' && address.hostname !== 'localhost';
}

export function isImageFileResource(source: string) {
  return /^(http:\/\/mono-image\.localhost\/resource\/|mono-image:\/\/localhost\/resource\/)/.test(source);
}
