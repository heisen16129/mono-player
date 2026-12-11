import type { Context, Fiber } from '@deepseek-ai/cordis';
import type { RemoteContext } from '../../remote-client/service';
import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import * as contract from '../../../../packages/plugin-contracts/src/artwork-remote.json';
import { imageDisplaySource, isThumbnailResource, versionedImageSource, requiresImageProxy } from '../../../platform/resources';
import { acquireSharedCoverImage } from './sharedCoverImage';

export interface ArtworkResource { url: string; release(): void; retry?: () => Promise<ArtworkResource> }
export interface ArtworkResources {
  acquire(artwork: string, version?: number | null, trackId?: number, original?: boolean, signal?: AbortSignal): Promise<ArtworkResource>;
  palette(pixels:string):Promise<string[]>;
  samplingSource(url:string):Promise<string>;
}
interface Entry { refs: number; controller: AbortController; promise: Promise<string>; close?: () => Promise<void> }
const consumers = new WeakMap<Fiber, ArtworkResources>();

export function createArtworkResources(ctx: Context | RemoteContext): ArtworkResources {
  const existing = consumers.get(ctx.fiber);
  if (existing) return existing;
  let live = true, running = 0;
  let client: Promise<RemoteNamespace<'open' | 'close' | 'palette' | 'readRemote', never>> | undefined;
  const entries = new Map<string, Entry>(), queue: (() => void)[] = [];
  const check = (signal?: AbortSignal) => { if (!live || signal?.aborted) throw Error('Artwork consumer has stopped'); };
  async function limit<T>(work: () => Promise<T>): Promise<T> {
    if (running >= 4 && queue.length >= 128) throw Error('Artwork queue capacity exceeded');
    if (running >= 4) await new Promise<void>(resolve => queue.push(resolve)); else running++;
    try { return await work(); } finally { const next = queue.shift(); if (next) next(); else running--; }
  }
  const destroy = (key: string, entry: Entry) => {
    if (entries.get(key) === entry) entries.delete(key);
    entry.controller.abort();
    void entry.close?.().catch(() => {});
  };
  async function acquire(artwork: string, version?: number | null, trackId?: number, original = false, signal?: AbortSignal, forceHost = false): Promise<ArtworkResource> {
    check(signal);
    const direct = imageDisplaySource(artwork);
    if (!forceHost && direct && !(original && isThumbnailResource(artwork))) {
      const url = versionedImageSource(direct, version);
      const localOriginal = /^(?:https?:\/\/mono-image\.localhost\/|mono-image:\/\/localhost\/)cover-originals\//i.test(url)
        || (url.startsWith('/api/mono/resource/') && !isThumbnailResource(url));
      if (localOriginal) return acquireSharedCoverImage(url, version, signal);
      return { url, release() {} };
    }
    const key = JSON.stringify([artwork, version, trackId, original]);
    let entry = entries.get(key);
    if (!entry) {
      if (entries.size >= 64) throw Error('Too many active artwork resources');
      entry = { refs: 0, controller: new AbortController(), promise: Promise.resolve('') };
      entries.set(key, entry);
      const owned = entry;
      entry.promise = limit(async () => {
        check(owned.controller.signal);
        if (!client) {
          const pending = (ctx as RemoteContext).remote.$mount({ namespace: contract.serviceId, methods: ['open', 'close', 'palette', 'readRemote'] });
          client = pending; void pending.catch(() => { if (client === pending) client = undefined; });
        }
        const remote = await client;
        check(owned.controller.signal);
        const resource = await remote.open<{ id: string; url: string }>({ artwork, original, ...(trackId && trackId > 0 ? { trackId } : {}) });
        let closed = false;
        owned.close = async () => { if (closed) return; closed = true; await remote.close({ id: resource.id }); };
        try {
          check(owned.controller.signal);
          return resource.url;
        } catch (error) { await owned.close().catch(() => {}); throw error; }
      });
    }
    const owned = entry; owned.refs++;
    let released = false;
    const release = () => { if (released) return; released = true; signal?.removeEventListener('abort', release); if (--owned.refs === 0) destroy(key, owned); };
    signal?.addEventListener('abort', release, { once: true });
    try { const url = await owned.promise; check(signal); if (released) throw Error('Artwork request was released'); return { url, release }; }
    catch (error) { release(); throw error; }
  }
  const service: ArtworkResources = {
    async samplingSource(url) {
      check();
      if (!requiresImageProxy(url, window.location.href)) return url;
      if(!client){const pending=(ctx as RemoteContext).remote.$mount({namespace:contract.serviceId,methods:['open','close','palette','readRemote']});client=pending;void pending.catch(()=>{if(client===pending)client=undefined;});}
      const remote=await client;check();
      const image = await remote.readRemote<{url:string}>({url});
      check();
      return image.url;
    },
    async palette(pixels){
      check();
      if(!client){const pending=(ctx as RemoteContext).remote.$mount({namespace:contract.serviceId,methods:['open','close','palette','readRemote']});client=pending;void pending.catch(()=>{if(client===pending)client=undefined;});}
      const remote=await client;check();const colors=await remote.palette<string[]>({pixels});check();return colors;
    },
    async acquire(artwork, version, trackId, original = false, signal) {
      const load = (original: boolean) => acquire(artwork, version, trackId, original, signal);
      const thumbnail = isThumbnailResource(artwork);
      const legacyOriginal = Boolean(trackId && /^(?:https?:\/\/mono-image\.localhost\/|mono-image:\/\/localhost\/)cover-originals\//i.test(artwork));
      let resource: ArtworkResource;
      try { resource = await load(original); }
      catch (error) {
        check(signal);
        if (legacyOriginal) return acquire(artwork, version, trackId, true, signal, true);
        if (!thumbnail) throw error;
        return load(!original);
      }
      if (!original && thumbnail) resource.retry = () => acquire(artwork, version, trackId, false, signal, true);
      return resource;
    },
  };
  consumers.set(ctx.fiber, service);
  ctx.effect(() => () => { live = false; for (const [key, entry] of entries) destroy(key, entry); consumers.delete(ctx.fiber); });
  return service;
}
