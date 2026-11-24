import type { SlotProps } from './ui-slots';

export interface LayoutSnapshot {
  /** null delegates to the application's existing navigation during migration. */
  readonly panelId: string | null;
  readonly props: SlotProps;
  readonly sidebarCollapsed: boolean;
}
export interface LayoutService {
  hideToTray(): Promise<void>;
  exitApp(): Promise<void>;
  selectPanel(id: string | null, props?: SlotProps): void;
  setSidebarCollapsed(collapsed: boolean): void;
  toggleSidebar(): void;
  updateViewport(width: number): void;
  getSnapshot(): LayoutSnapshot;
  subscribe(listener: () => void): () => void;
}

export interface LibraryPanelSnapshot {
  readonly width: number;
  readonly displayedWidth: number;
  readonly resizing: boolean;
}
export interface LibraryPanelPointer {
  readonly button: number;
  readonly clientX: number;
  preventDefault(): void;
  stopPropagation(): void;
}
export interface LibraryPanelService {
  getSnapshot(): LibraryPanelSnapshot;
  subscribe(listener: () => void): () => void;
  loadLibraryPanelWidth(): Promise<void>;
  startLibraryPanelResize(event: LibraryPanelPointer): () => void;
}
