import type { LyricsBackgroundSnapshot } from './lyricsSnapshot';

export function backgroundSnapshotKey(input: LyricsBackgroundSnapshot) {
  return JSON.stringify([input.cover, input.isPlaying, Object.entries(input.options).sort(([a], [b]) => a.localeCompare(b))]);
}

async function frameSafeCover(source: string): Promise<string | null> {
  if (source.startsWith('/')) return new URL(source, document.baseURI).href;
  if (!source.startsWith('blob:') && (!source.startsWith('data:image/') || source.length < 20000)) return source;
  // Host-owned blob URLs are not readable in the opaque page. Sample the existing
  // local blob; do not download it again or pass an oversized image on the port.
  const response = await fetch(source);
  if (!response.ok) return null;
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    for (const bound of [128, 64]) {
      const scale = Math.min(1, bound / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const cover = canvas.toDataURL('image/jpeg', .8);
      if (cover.length < 20000) return cover;
    }
    return null;
  } finally { bitmap.close(); }
}

export function createBackgroundCoverReader(convert = frameSafeCover) {
  let last: { source: string; result: Promise<string | null> } | undefined;
  return (source: string | null) => {
    if (!source) { last = undefined; return Promise.resolve(null); }
    if (last?.source === source) return last.result;
    const result = convert(source).catch(() => null);
    last = { source, result };
    return result;
  };
}
