export type NotificationVariant = 'success' | 'error' | 'info';

export interface NotificationSnapshot {
  readonly message: string | null;
  readonly variant: NotificationVariant;
}

/** Transient application notifications, owned by the provider instance. */
export interface NotificationsService {
  getSnapshot(): NotificationSnapshot;
  subscribe(listener: () => void): () => void;
  show(message: string, variant?: NotificationVariant): void;
  close(): void;
}
