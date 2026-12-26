export type NotificationVariant = 'success' | 'error' | 'info';

export interface ShowNotification { message: string; type: NotificationVariant }

export interface NotificationSnapshot {
  readonly message: string | null;
  readonly variant: NotificationVariant;
}

/** Transient application notifications, owned by the provider instance. */
export interface NotificationsService {
  getSnapshot(): NotificationSnapshot;
  subscribe(listener: () => void): () => void;
  showNotification(input: ShowNotification): void;
  close(): void;
}
