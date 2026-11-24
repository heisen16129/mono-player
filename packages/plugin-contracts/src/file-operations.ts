export interface FileFilter { name: string; extensions: string[] }
export interface FileSelectionOptions { multiple?: boolean; title?: string; filters?: FileFilter[]; signal?: AbortSignal }
export interface FolderSelectionOptions { multiple?: boolean; title?: string; signal?: AbortSignal }
export interface FileEntry { id: string; path: string; name: string; kind: 'file' | 'directory'; size: number; modifiedMs: number | null }
export interface FileOperations {
  openDirectory(path: string): Promise<void>;
  revealFile(path: string): Promise<void>;
  selectFiles(options?: FileSelectionOptions): Promise<FileEntry[] | null>;
  selectFolders(options?: FolderSelectionOptions): Promise<FileEntry[] | null>;
  stat(id: string): Promise<FileEntry>;
  listDirectory(id: string, offset?: number, limit?: number): Promise<{ entries: FileEntry[]; total: number }>;
  readChunk(id: string, offset: number, maxBytes?: number): Promise<{ data: Uint8Array; nextOffset: number; eof: boolean }>;
  writeChunk(id: string, offset: number, data: Uint8Array, truncate?: boolean): Promise<{ written: number; nextOffset: number }>;
  createFile(directoryId: string, name: string): Promise<FileEntry>;
  createDirectory(directoryId: string, name: string): Promise<FileEntry>;
  rename(id: string, name: string): Promise<FileEntry>;
  remove(id: string, recursive?: boolean): Promise<void>;
  releaseEntry(id: string): Promise<void>;
}
