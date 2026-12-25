import type { FileOperations } from './file-operations';
export type FileArea = 'music' | 'covers' | 'cache' | 'logs';
export interface StoredFile { id: string; area: FileArea; name: string; size: number }
export interface FileBucket {
  begin(name: string, size: number): Promise<string>;
  writeChunk(uploadId: string, offset: number, data: Uint8Array): Promise<number>;
  commit(uploadId: string): Promise<StoredFile>;
  abort(uploadId: string): Promise<void>;
  stat(id: string): Promise<StoredFile>;
  readChunk(id: string, offset: number, maxBytes?: number): Promise<{ data: Uint8Array; nextOffset: number; eof: boolean }>;
  list(offset?: number, limit?: number): Promise<{ files: StoredFile[]; total: number }>;
  delete(id: string): Promise<boolean>;
}
export interface FileStorage extends FileOperations {
  openResource(id: string): Promise<{ url: string; close(): Promise<void> }>;
  open(area: FileArea): Promise<FileBucket>;
  readBlob(path: string, maxBytes?: number): Promise<Blob>;
  /** Authorized Tauri image protocol URL; not image bytes or a data URL. */
  readImage(id: string): Promise<string>;
}
