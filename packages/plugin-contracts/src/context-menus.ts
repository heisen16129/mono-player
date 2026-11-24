export interface TrackMenu<T> { readonly track: T; readonly x: number; readonly y: number }
export interface PlaylistMenu<P> { readonly playlist: P; readonly x: number; readonly y: number }
export interface ContextMenusSnapshot<T, P> {
  readonly track: TrackMenu<T> | null;
  readonly playlist: PlaylistMenu<P> | null;
}
export interface ContextMenusService<T, P> {
  getSnapshot(): ContextMenusSnapshot<T, P>;
  subscribe(listener: () => void): () => void;
  openTrack(track: T, x: number, y: number): void;
  openPlaylist(playlist: P, x: number, y: number): void;
  closeTrack(): void;
  closePlaylist(): void;
  close(): void;
}
