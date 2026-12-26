export interface FileFilter { name: string; extensions: string[] }
export interface FileSelectionOptions { multiple?: boolean; title?: string; filters?: FileFilter[]; signal?: AbortSignal }
export interface FolderSelectionOptions { multiple?: boolean; title?: string; signal?: AbortSignal }
export interface FileInfo { path: string; name: string; kind: 'file' | 'directory'; size: number; createdMs: number | null; modifiedMs: number | null }
export interface FileEntry extends FileInfo { id: string }
export interface FileOperations {
  openDirectory(path: string): Promise<void>;
  revealFile(path: string): Promise<void>;
  selectFiles(options?: FileSelectionOptions): Promise<FileEntry[] | null>;
  selectFolders(options?: FolderSelectionOptions): Promise<FileEntry[] | null>;
  stat(path: string): Promise<FileInfo>;
  listDirectory(path: string, offset?: number, limit?: number): Promise<{ entries: FileInfo[]; total: number }>;
  readChunk(path: string, offset: number, maxBytes?: number): Promise<{ data: Uint8Array; nextOffset: number; eof: boolean }>;
  writeChunk(path: string, offset: number, data: Uint8Array, truncate?: boolean): Promise<{ written: number; nextOffset: number }>;
  createFile(directoryPath: string, name: string): Promise<FileInfo>;
  createDirectory(directoryPath: string, name: string): Promise<FileInfo>;
  rename(path: string, name: string): Promise<FileInfo>;
  remove(path: string, recursive?: boolean): Promise<void>;
  releaseEntry(id: string): Promise<void>;
}
