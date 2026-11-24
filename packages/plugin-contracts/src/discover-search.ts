export interface DiscoverSearchSnapshot<T> {
  readonly activeProviderId: string | null;
  readonly isOpen: boolean;
  readonly query: string;
  readonly results: readonly T[];
}
export interface DiscoverSearchState<T> extends DiscoverSearchSnapshot<T> { readonly error: string | null; readonly revision: number }
export interface DiscoverSearchService<T> {
  getSnapshot(): DiscoverSearchState<T>;
  subscribe(listener: () => void): () => void;
  /** Async view deliveries return false after their provider stops. */
  update(snapshot: DiscoverSearchSnapshot<T>): boolean;
  setError(message: string | null): boolean;
  reset(): void;
}
