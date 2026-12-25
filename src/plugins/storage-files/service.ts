import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import { Context, type Fiber } from '@deepseek-ai/cordis';
import { Operations } from '../file-operations-service/service';
import type { FileStorage, FileBucket, FileArea } from '../../../packages/plugin-contracts/src/storage-files';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import * as contract from '../../../packages/plugin-contracts/src/storage-files-remote.json';
import { createRemoteClient } from '../remote-client/client';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import type {} from '../storage/service';
import { isImageFileResource } from '../../platform/resources';

export class Files extends Operations implements FileStorage {
  private resources = new WeakMap<Fiber, Promise<RemoteNamespace>>();
  async openResource(id: string) {
    const ctx = this.ctx;
    const check = () => { if (!this.live || ![1, 2].includes(ctx.fiber.state)) throw Error('File storage consumer has stopped'); };
    check();
    let client = this.resources.get(ctx.fiber);
    if (!client) {
      const resourceClient = createRemoteClient(ctx.get('mono.remote-client') as GatewayService);
      ctx.effect(() => () => resourceClient.$close());
      client = resourceClient.$mount({ namespace: contract.serviceId, methods: ['openResource', 'closeResource'] });
      this.resources.set(ctx.fiber, client);
      void client.catch(() => { if (this.resources.get(ctx.fiber) === client) this.resources.delete(ctx.fiber); });
    }
    const remote = await client;
    check();
    const result = await remote.openResource<{ id: string; url: string }>({ id });
    let closed = false;
    const close = async () => { if (closed) return; closed = true; await remote.closeResource({ id: result.id }); };
    try { check(); } catch (error) { await close().catch(() => {}); throw error; }
    ctx.effect(() => () => { void close().catch(() => {}); });
    return { url: result.url, close };
  }
  async readImage(id: string): Promise<string> {
    const resource = await this.openResource(id);
    if (!isImageFileResource(resource.url)) {
      await resource.close(); throw Error('Resource is not an image');
    }
    return resource.url;
  }
  async readBlob(path: string, maxBytes = 16 * 1024 * 1024): Promise<Blob> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 64 * 1024 * 1024) throw Error('Invalid resource size limit');
    const before = await this.stat(path);
    if (before.kind !== 'file' || before.size > maxBytes) throw Error('Resource exceeds size limit or is not a file');
    const chunks: ArrayBuffer[] = [];
    let offset = 0;
    for (;;) {
      const chunk = await this.readChunk(path, offset, Math.min(32768, maxBytes - offset + 1));
      if (chunk.nextOffset !== offset + chunk.data.length || chunk.nextOffset > before.size || (!chunk.data.length && !chunk.eof)) throw Error('Resource changed during reading');
      chunks.push(Uint8Array.from(chunk.data).buffer);
      offset = chunk.nextOffset;
      if (chunk.eof) break;
    }
    const after = await this.stat(path);
    if (offset !== before.size || after.size !== before.size || after.modifiedMs !== before.modifiedMs) throw Error('Resource changed during reading');
    return new Blob(chunks);
  }
  private live = true;
  private bucketClients = new WeakMap<Fiber, Promise<RemoteNamespace>>();
  constructor(ctx: Context) {
    super(ctx, 'mono.storage-files');
    ctx['mono.storage'].mountForm('files', this);
    ctx.effect(() => () => { this.live = false; });
  }
  async open(area: FileArea): Promise<FileBucket> {
    if (!['music', 'covers', 'cache', 'logs'].includes(area)) throw Error('Invalid storage area');
    const ctx = this.ctx;
    const check = () => { if (!this.live || ![1, 2].includes(ctx.fiber.state)) throw Error('File storage consumer has stopped'); };
    check();
    let client = this.bucketClients.get(ctx.fiber);
    if (!client) {
      const remoteClient = createRemoteClient(ctx.get('mono.remote-client') as GatewayService);
      ctx.effect(() => () => remoteClient.$close());
      client = remoteClient.$mount({ namespace: contract.serviceId, methods: ['begin', 'writeChunk', 'commit', 'abort', 'stat', 'readChunk', 'list', 'delete'] });
      this.bucketClients.set(ctx.fiber, client);
      void client.catch(() => { if (this.bucketClients.get(ctx.fiber) === client) this.bucketClients.delete(ctx.fiber); });
    }
    const remote = await client;
    check();
    const call = async <T>(method: string, params: unknown): Promise<T> => { check(); const value = await remote[method](params); check(); return value as T; };
    return {
      async begin(name, size) { return (await call<{ uploadId: string }>('begin', { area, name, size })).uploadId; },
      async writeChunk(uploadId, offset, data) {
        if (!data.length || data.length > 32768) throw Error('File chunks must contain 1–32768 bytes');
        const dataBase64 = btoa(String.fromCharCode(...data));
        return (await call<{ written: number }>('writeChunk', { uploadId, offset, dataBase64 })).written;
      },
      commit: uploadId => call('commit', { uploadId }),
      abort: uploadId => call('abort', { uploadId }),
      stat: id => call('stat', { area, id }),
      async readChunk(id, offset, maxBytes = 32768) {
        const value = await call<{ dataBase64: string; nextOffset: number; eof: boolean }>('readChunk', { area, id, offset, maxBytes });
        const data = Uint8Array.from(atob(value.dataBase64), character => character.charCodeAt(0));
        return { data, nextOffset: value.nextOffset, eof: value.eof };
      },
      list: (offset = 0, limit = 50) => call('list', { area, offset, limit }),
      delete: id => call('delete', { area, id }),
    };
  }
}

export const name = 'mono.storage-files';
export const inject = clientInject(monoClientPackage);
export function apply(ctx: Context) { new Files(ctx); }
declare module '@deepseek-ai/cordis' { interface Context { 'mono.storage-files': FileStorage } }
