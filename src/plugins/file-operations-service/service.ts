import { Context, Service, type Fiber } from '@deepseek-ai/cordis';
import type { FileOperations, FileSelectionOptions, FileEntry, FileInfo } from '../../../packages/plugin-contracts/src/file-operations';
import type { RemoteNamespace } from '../../../packages/plugin-contracts/src/remote-client';
import { createRemoteClient } from '../remote-client/client';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';
import * as contract from '../../../packages/plugin-contracts/src/file-operations-remote.json';
import type {} from '../timer/service';

export class Operations extends Service implements FileOperations {
  private active = true;
  private clients = new WeakMap<Fiber, Map<string, Promise<RemoteNamespace>>>();
  constructor(ctx: Context, name = 'mono.file-operations-ui') { super(ctx, name); ctx.effect(() => () => { this.active = false; }); }
  private check(ctx: Context) { if (!this.active || ![1, 2].includes(ctx.fiber.state)) throw Error('File operations consumer has stopped'); }
  private async client(ctx: Context, method: string) {
    this.check(ctx);
    const groups = [ ['beginSelection', 'readSelection', 'cancelSelection', 'releaseEntry'],
      ['stat', 'listDirectory', 'readChunk'], ['writeChunk', 'createFile', 'createDirectory', 'rename'], ['remove'], ['openDirectory', 'revealFile'] ];
    const methods = groups.find(group => group.includes(method));
    if (!methods) throw Error('Unknown file operation');
    const key = methods[0];
    let clients = this.clients.get(ctx.fiber);
    if (!clients) { clients = new Map(); this.clients.set(ctx.fiber, clients); }
    let client = clients.get(key);
    if (!client) {
      // Each permission group has its own namespace instance. A selector must not import write/delete methods.
      const remote = createRemoteClient(ctx.get('mono.remote-client') as GatewayService);
      ctx.effect(() => () => remote.$close());
      client = remote.$mount({ namespace: contract.serviceId, methods });
      clients.set(key, client);
      void client.catch(() => { if (clients.get(key) === client) clients.delete(key); });
    }
    const result = await client; this.check(ctx); return result;
  }
  async openDirectory(path: string) {
    const ctx = this.ctx, remote = await this.client(ctx, 'openDirectory');
    await remote.openDirectory({ path }); this.check(ctx);
  }
  async revealFile(path: string) {
    const ctx = this.ctx, remote = await this.client(ctx, 'revealFile');
    await remote.revealFile({ path }); this.check(ctx);
  }
  private async call<T>(method: string, params: unknown): Promise<T> {
    const ctx = this.ctx, remote = await this.client(ctx, method);
    const result = await remote[method](params); this.check(ctx); return result as T;
  }
  stat(path: string) { return this.call<FileInfo>('stat', { path }); }
  listDirectory(path: string, offset = 0, limit = 50) { return this.call<{ entries: FileInfo[]; total: number }>('listDirectory', { path, offset, limit }); }
  async readChunk(path: string, offset: number, maxBytes = 32768) {
    const result = await this.call<{ dataBase64: string; nextOffset: number; eof: boolean }>('readChunk', { path, offset, maxBytes });
    return { data: Uint8Array.from(atob(result.dataBase64), character => character.charCodeAt(0)), nextOffset: result.nextOffset, eof: result.eof };
  }
  writeChunk(path: string, offset: number, data: Uint8Array, truncate = false) {
    if (data.length > 32768 || (!data.length && !truncate)) return Promise.reject(new Error('Invalid file chunk'));
    return this.call<{ written: number; nextOffset: number }>('writeChunk', { path, offset, dataBase64: btoa(String.fromCharCode(...data)), truncate });
  }
  createFile(path: string, name: string) { return this.call<FileInfo>('createFile', { path, name }); }
  createDirectory(path: string, name: string) { return this.call<FileInfo>('createDirectory', { path, name }); }
  rename(path: string, name: string) { return this.call<FileInfo>('rename', { path, name }); }
  remove(path: string, recursive = false) { return this.call<void>('remove', { path, recursive }); }
  releaseEntry(id: string) { return this.call<void>('releaseEntry', { id }); }
  selectFiles(options: FileSelectionOptions = {}) { return this.select(this.ctx, 'files', options); }
  selectFolders(options: Omit<FileSelectionOptions, 'filters'> = {}) { return this.select(this.ctx, 'folders', options); }
  private async select(ctx: Context, kind: 'files' | 'folders', options: FileSelectionOptions) {
    const { signal, multiple = false, title, filters } = options;
    const check = () => { this.check(ctx); if (signal?.aborted) throw new DOMException('Selection canceled', 'AbortError'); };
    check();
    const remote = await this.client(ctx, 'beginSelection');
    const { selectionId } = await remote.beginSelection<{ selectionId: string }>({ kind, multiple, ...(title === undefined ? {} : { title }), ...(filters === undefined ? {} : { filters: filters.map(filter => ({ name: filter.name, extensions: [...filter.extensions] })) }) }, { signal });
    let completed = false;
    try {
      for (;;) {
        check();
        const result = await remote.readSelection<{ done: boolean; entries: FileEntry[] | null }>({ selectionId }, { signal });
        check();
        if (result.done) { completed = true; return result.entries; }
        await ctx.timeout(200);
      }
    } finally {
      if (!completed) await remote.cancelSelection({ selectionId }).catch(() => {});
    }
  }
}
