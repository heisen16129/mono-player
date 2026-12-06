interface CoverRead {
  readers: number;
  controller: AbortController;
  url?: string;
  ready: Promise<string>;
}

const covers = new Map<string, CoverRead>();

export async function acquireSharedCoverImage(source: string, version?: number | null, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const key = JSON.stringify([source, version ?? null]);
  let entry = covers.get(key);
  if (!entry) {
    const controller = new AbortController();
    const read: CoverRead = { readers: 0, controller, ready: fetch(source, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Could not read cover image');
        return response.blob();
      })
      .then(blob => {
        controller.signal.throwIfAborted();
        if (!blob.size || (blob.type && !blob.type.startsWith('image/'))) return source;
        return read.url = URL.createObjectURL(blob);
      })
      .catch(error => { if (controller.signal.aborted) throw error; return source; }),
    };
    covers.set(key, read);
    entry = read;
  }
  const read = entry;
  read.readers++;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    signal?.removeEventListener('abort', release);
    if (--read.readers !== 0) return;
    covers.delete(key);
    read.controller.abort();
    if (read.url) URL.revokeObjectURL(read.url);
  };
  signal?.addEventListener('abort', release, { once: true });
  try {
    const url = await read.ready;
    signal?.throwIfAborted();
    return { url, release };
  } catch (error) {
    release();
    throw error;
  }
}
