export interface WindowPoint { x: number; y: number }
export interface WindowSize { width: number; height: number }
export interface CloseRequest { preventDefault(): void }
export type WindowUnlisten = () => void;

/** Operations on the window owning the current frontend document. */
export interface WindowClient {
  isMaximized(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  setFullscreen(enabled: boolean): Promise<void>;
  maximize(): Promise<void>;
  unmaximize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  minimize(): Promise<void>;
  startDragging(): Promise<void>;
  close(): Promise<void>;
  destroy(): Promise<void>;
  outerPosition(): Promise<WindowPoint>;
  innerPosition(): Promise<WindowPoint>;
  innerSize(): Promise<WindowSize>;
  setIgnoreCursorEvents(ignore: boolean): Promise<void>;
  onCloseRequested(listener: (request: CloseRequest) => void | Promise<void>): Promise<WindowUnlisten>;
  onMoved(listener: () => void): Promise<WindowUnlisten>;
}
export interface WindowPlatform {
  readonly capabilities: {
    readonly fullscreen: boolean;
    readonly nativeControls: boolean;
  };
  readonly currentWindow: WindowClient;
  cursorPosition(): Promise<WindowPoint>;
}
