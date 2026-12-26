import type { LibraryScanProgress } from './library';

export interface ScanFolder { readonly path: string; readonly checked: boolean }
export interface ScanDialogTask { readonly running: boolean; readonly canceling: boolean; readonly progress: LibraryScanProgress | null }
export interface ScanDialogSnapshot {
  readonly session: number;
  readonly open: boolean;
  readonly folders: readonly ScanFolder[];
  readonly task: ScanDialogTask;
}
export interface ScanFolderSelection { readonly token: symbol }
export interface ScanDialogService {
  selectFolder(title: string, signal?: AbortSignal): Promise<string | null>;
  getSnapshot(): ScanDialogSnapshot;
  subscribe(listener: () => void): () => void;
  open(paths: readonly string[]): void;
  close(): void;
  setChecked(path: string, checked: boolean): void;
  remove(path: string): void;
  beginSelection(): ScanFolderSelection | null;
  isSelectionCurrent(selection: ScanFolderSelection): boolean;
  acceptSelection(selection: ScanFolderSelection, path: string): boolean;
  updateTask(task: ScanDialogTask): void;
  completeScan(session: number): void;
}
